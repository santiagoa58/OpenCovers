#!/usr/bin/env bash
# Deploy the two-container OpenCovers Cloud Run service.
#
# Cloud Shell (one-off): PROJECT_ID=... bash deploy/cloudrun/deploy.sh
# GitHub Actions: SKIP_BUILD=1 IMAGE_TAG=<commit-sha> PROJECT_ID=... bash deploy/cloudrun/deploy.sh
# PUBLIC_URL may be set to a verified HTTPS custom domain. Credentials stay in Secret Manager.
set -euo pipefail

: "${PROJECT_ID:?Set PROJECT_ID to the Google Cloud project ID}"
REGION="${REGION:-us-east1}"
SERVICE="${SERVICE:-opencovers}"
ARTIFACT_REPO="${ARTIFACT_REPO:-opencovers}"
DB_SECRET="${DB_SECRET:-opencovers-database-url}"
AUTH_SECRET="opencovers-auth-secret"
BLOCKLIST_SECRET="opencovers-blocklist-key"
GATEWAY_SECRET="${GATEWAY_SECRET:-opencovers-ai-gateway-key}"
SA_NAME="opencovers-runtime"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
SKIP_BUILD="${SKIP_BUILD:-0}"

command -v gcloud >/dev/null
[[ -f apps/api/Dockerfile && -f apps/web/Dockerfile ]] || {
  echo 'Run this from the root of the OpenCovers repository.' >&2
  exit 1
}

# CI uses prebuilt Artifact Registry images. It must not need administrative
# permissions to create service accounts, secrets, repositories or enable APIs.
if [[ "$SKIP_BUILD" != "1" ]]; then
  command -v git >/dev/null
  command -v openssl >/dev/null

  gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
    artifactregistry.googleapis.com secretmanager.googleapis.com iam.googleapis.com \
    --project "$PROJECT_ID" --quiet

  if ! gcloud secrets describe "$DB_SECRET" --project "$PROJECT_ID" >/dev/null 2>&1; then
    echo "Missing Secret Manager secret: $DB_SECRET" >&2
    exit 1
  fi

  if ! gcloud artifacts repositories describe "$ARTIFACT_REPO" \
    --project "$PROJECT_ID" --location "$REGION" >/dev/null 2>&1; then
    gcloud artifacts repositories create "$ARTIFACT_REPO" \
      --project "$PROJECT_ID" --location "$REGION" \
      --repository-format=docker --description='OpenCovers container images' --quiet
  fi

  create_random_secret() {
    local name="$1"
    if ! gcloud secrets describe "$name" --project "$PROJECT_ID" >/dev/null 2>&1; then
      openssl rand -hex 32 | tr -d '\n' | gcloud secrets create "$name" \
        --project "$PROJECT_ID" --replication-policy=automatic \
        --data-file=- --quiet >/dev/null
    fi
  }
  create_random_secret "$AUTH_SECRET"
  create_random_secret "$BLOCKLIST_SECRET"

  if ! gcloud iam service-accounts describe "$SA_EMAIL" \
    --project "$PROJECT_ID" >/dev/null 2>&1; then
    gcloud iam service-accounts create "$SA_NAME" \
      --project "$PROJECT_ID" --display-name='OpenCovers runtime' --quiet
  fi

  for secret in "$DB_SECRET" "$AUTH_SECRET" "$BLOCKLIST_SECRET"; do
    gcloud secrets add-iam-policy-binding "$secret" \
      --project "$PROJECT_ID" \
      --member="serviceAccount:${SA_EMAIL}" \
      --role='roles/secretmanager.secretAccessor' --quiet >/dev/null
  done
fi

IMAGE_TAG="${IMAGE_TAG:-$(git rev-parse --short=12 HEAD)}"
IMAGE_BASE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${ARTIFACT_REPO}"
API_IMAGE="${IMAGE_BASE}/api:${IMAGE_TAG}"
WEB_IMAGE="${IMAGE_BASE}/web:${IMAGE_TAG}"

if [[ "$SKIP_BUILD" != "1" ]]; then
  gcloud builds submit . --project "$PROJECT_ID" --region "$REGION" \
    --config=deploy/cloudrun/cloudbuild.yaml \
    --substitutions="_API_IMAGE=${API_IMAGE},_WEB_IMAGE=${WEB_IMAGE}" --quiet
fi

# Preserve the existing Better Auth URL on routine deploys. Cloud Run has
# multiple valid run.app hostname formats; status.url can differ from the
# hostname users registered against. Changing baseURL silently breaks auth.
command -v jq >/dev/null
EXISTING_CONFIG="$(gcloud run services describe "$SERVICE" \
  --project "$PROJECT_ID" --region "$REGION" --format=json 2>/dev/null || true)"
EXISTING_URL="$(printf '%s' "$EXISTING_CONFIG" | jq -r '.status.url // empty')"
EXISTING_AUTH_ORIGIN="$(printf '%s' "$EXISTING_CONFIG" | jq -r \
  '[.spec.template.spec.containers[]? | select(.name=="api") | .env[]? | select(.name=="BETTER_AUTH_URL") | .value][0] // empty')"
EXISTING_TRUSTED_ORIGINS="$(printf '%s' "$EXISTING_CONFIG" | jq -r \
  '[.spec.template.spec.containers[]? | select(.name=="api") | .env[]? | select(.name=="TRUSTED_ORIGINS") | .value][0] // empty')"

# Never switch Better Auth to a pending certificate / unready custom domain.
# This allows CI to deploy normally even when the repository's PUBLIC_URL
# variable was configured before Google finishes certificate provisioning.
if [[ -n "${PUBLIC_URL:-}" ]]; then
  if ! curl --fail --silent --show-error --max-time 20 \
    --output /dev/null "${PUBLIC_URL%/}/health"; then
    echo "Public URL not serving a healthy HTTPS endpoint yet; preserving the existing Better Auth origin." >&2
    PUBLIC_URL=""
  fi
fi
if [[ -z "${PUBLIC_URL:-}" && -n "$EXISTING_URL" && -z "$EXISTING_AUTH_ORIGIN" ]]; then
  echo 'Cannot read the existing Better Auth origin; refusing to change it. Set PUBLIC_URL explicitly after checking HTTPS.' >&2
  exit 1
fi
APP_ORIGIN="${PUBLIC_URL:-${EXISTING_AUTH_ORIGIN:-${EXISTING_URL:-https://placeholder.invalid}}}"
APP_ORIGIN="${APP_ORIGIN%/}"
case "$APP_ORIGIN" in
  https://*) ;;
  *) echo 'PUBLIC_URL must be an HTTPS origin, without a path.' >&2; exit 1 ;;
esac

TRUSTED_ORIGINS="${EXISTING_TRUSTED_ORIGINS:-$APP_ORIGIN}"
if [[ ",$TRUSTED_ORIGINS," != *",$APP_ORIGIN,"* ]]; then
  TRUSTED_ORIGINS="${TRUSTED_ORIGINS},${APP_ORIGIN}"
fi

# For a new service, keep registration closed until the real origin is known.
# Every deployment defaults to closed so CI cannot accidentally reopen signup.
SIGNUP="${SIGNUP:-closed}"
case "$SIGNUP" in
  first-user|closed) ;;
  *) echo 'SIGNUP must be closed or first-user.' >&2; exit 1 ;;
esac

# The staff app's assistant needs a Vercel AI Gateway key. Like every other credential it lives in Secret Manager
# (docs/deploy.md, Assistant, says how to store it) and Cloud Run mounts it: it is never an environment variable
# in plain text, and never passes through GitHub. CI must not deploy without it (REQUIRE_ASSISTANT=1): an app
# that shows an assistant nobody can use is a broken release.
API_SECRETS="DATABASE_URL=${DB_SECRET}:latest,BETTER_AUTH_SECRET=${AUTH_SECRET}:latest,BLOCKLIST_KEY=${BLOCKLIST_SECRET}:latest"
if gcloud secrets versions describe latest --secret="$GATEWAY_SECRET" --project "$PROJECT_ID" >/dev/null 2>&1; then
  API_SECRETS="${API_SECRETS},AI_GATEWAY_API_KEY=${GATEWAY_SECRET}:latest"
elif [[ "${REQUIRE_ASSISTANT:-0}" == "1" ]]; then
  echo "Cannot read the Secret Manager secret ${GATEWAY_SECRET}: the assistant would be off." >&2
  echo "Create it and grant the two accounts access to it: see docs/deploy.md, Assistant." >&2
  exit 1
else
  echo "No Secret Manager secret ${GATEWAY_SECRET}: deploying with the assistant off." >&2
fi

# IMPORTANT: global flags must precede --container; later flags are
# container-scoped. Wait for the API startup probe before starting Caddy,
# avoiding transient /api and /health proxy failures on cold starts.
# TODO(deploy): --cpu-throttling with --min-instances=0 gives the API CPU only while a request is in flight and scales it to zero when idle. apps/api/src/index.ts delivers webhooks every 5 s and runs retention every hour with setInterval, so on a quiet site webhooks wait for the next visitor and retention can go days without running.
# Use --no-cpu-throttling and --min-instances=1 for the api container, or move both jobs to Cloud Run Jobs or Scheduler.
#
# TODO(deploy): --timeout=120 caps every request, streaming answers included, at 2 minutes. The assistant chat streams up to 12 model steps after reading attached files (assistant-chat.ts), and neither Caddy nor the API sets a limit of its own, so Cloud Run is the only cut. A long answer is closed mid-stream and the staff app shows a broken reply.
# Raise it (Cloud Run allows up to 60 minutes) or end the turn cleanly in the API before 120 s.
#
# TODO(deploy): --set-env-vars and --set-secrets replace the whole environment on every deploy. RESEND_API_KEY, RESEND_FROM_EMAIL, WIDGET_ADDRESS, MCP_REMOTE, PUBLIC_CHALLENGE_SECRET and ASSISTANT_MODEL are never set here, so anything added by hand in the console is lost on the next push, and this deployment has no confirmation emails and no booking widget (a production API without WIDGET_ADDRESS serves none).
# Pass them through (secrets from Secret Manager), or document that this deployment has neither.
#
gcloud run deploy "$SERVICE" \
  --project "$PROJECT_ID" --region "$REGION" --platform=managed \
  --execution-environment=gen2 --min-instances=0 --max-instances=1 \
  --cpu-throttling --concurrency=20 --timeout=120 \
  --service-account="$SA_EMAIL" --allow-unauthenticated --quiet \
  --container=web --image="$WEB_IMAGE" --port=8080 --memory=256Mi \
  --depends-on=api \
  --set-env-vars='SITE_ADDRESS=:8080,API_UPSTREAM=localhost:3000' \
  --container=api --image="$API_IMAGE" --memory=512Mi \
  --command=pnpm --args=start \
  --startup-probe='tcpSocket.port=3000,periodSeconds=2,timeoutSeconds=2,failureThreshold=60' \
  --set-secrets="$API_SECRETS" \
  --set-env-vars="^@^PORT=3000@SIGNUP=${SIGNUP}@TRUST_PROXY=true@RATE_LIMIT=on@BETTER_AUTH_URL=${APP_ORIGIN}@TRUSTED_ORIGINS=${TRUSTED_ORIGINS}"

APP_URL="$(gcloud run services describe "$SERVICE" \
  --project "$PROJECT_ID" --region "$REGION" \
  --format='value(status.url)')"
[[ "$APP_URL" == https://* ]] || {
  echo 'Cloud Run did not return an HTTPS service URL.' >&2
  exit 1
}

# First deployment has no run.app URL until Cloud Run has created the service.
if [[ "$APP_ORIGIN" == "https://placeholder.invalid" ]]; then
  APP_ORIGIN="$APP_URL"
  TRUSTED_ORIGINS="$APP_URL"
  gcloud run services update "$SERVICE" \
    --project "$PROJECT_ID" --region "$REGION" --quiet --container=api \
    --update-env-vars="^@^BETTER_AUTH_URL=${APP_ORIGIN}@TRUSTED_ORIGINS=${TRUSTED_ORIGINS}@SIGNUP=${SIGNUP}"
fi

printf '\nImage tag: %s\nService URL: %s\nCanonical origin: %s\nHealth: %s/health\nSignup: %s\n' \
  "$IMAGE_TAG" "$APP_URL" "$APP_ORIGIN" "$APP_URL" "$SIGNUP"
