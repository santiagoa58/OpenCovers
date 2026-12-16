#!/usr/bin/env bash
# Store the Vercel AI Gateway key of the staff app's assistant in Secret Manager, where the Cloud Run deploy
# mounts it from. The key is typed here once and never passes through GitHub or a command line.
#
# Cloud Shell, once, and again whenever the key is replaced:
#   PROJECT_ID=... bash deploy/cloudrun/set-assistant-key.sh
# The running service picks a new key up at its next deploy.
set -euo pipefail

: "${PROJECT_ID:?Set PROJECT_ID to the Google Cloud project ID}"
GATEWAY_SECRET="${GATEWAY_SECRET:-opencovers-ai-gateway-key}"
RUNTIME_SA="opencovers-runtime@${PROJECT_ID}.iam.gserviceaccount.com"
DEPLOYER_SA="${DEPLOYER_SA:-opencovers-deployer@${PROJECT_ID}.iam.gserviceaccount.com}"

command -v gcloud >/dev/null

exists=0
if gcloud secrets describe "$GATEWAY_SECRET" --project "$PROJECT_ID" >/dev/null 2>&1; then exists=1; fi

read -r -s -p 'Paste the Vercel AI Gateway key and press Enter (it is not shown). Leave it empty to keep the current key: ' KEY
echo

if [[ -n "$KEY" ]]; then
  [[ "$KEY" =~ ^[A-Za-z0-9._-]+$ ]] || {
    echo 'That does not look like a Vercel AI Gateway key. Paste it again, with no spaces or quotes.' >&2
    exit 1
  }
  if [[ "$exists" == "1" ]]; then
    printf '%s' "$KEY" | gcloud secrets versions add "$GATEWAY_SECRET" \
      --project "$PROJECT_ID" --data-file=- --quiet >/dev/null
  else
    printf '%s' "$KEY" | gcloud secrets create "$GATEWAY_SECRET" \
      --project "$PROJECT_ID" --replication-policy=automatic --data-file=- --quiet >/dev/null
  fi
elif [[ "$exists" != "1" ]]; then
  echo "There is no key yet in ${GATEWAY_SECRET}, so one is needed." >&2
  exit 1
fi
unset KEY

# The running API reads the key. The deployer only checks that it is there, and cannot read it.
gcloud secrets add-iam-policy-binding "$GATEWAY_SECRET" --project "$PROJECT_ID" \
  --member="serviceAccount:${RUNTIME_SA}" --role='roles/secretmanager.secretAccessor' --quiet >/dev/null
if gcloud iam service-accounts describe "$DEPLOYER_SA" --project "$PROJECT_ID" >/dev/null 2>&1; then
  gcloud secrets add-iam-policy-binding "$GATEWAY_SECRET" --project "$PROJECT_ID" \
    --member="serviceAccount:${DEPLOYER_SA}" --role='roles/secretmanager.viewer' --quiet >/dev/null
fi

printf '\nThe key is in Secret Manager as %s.\nDeploy again (push to main, or run the CI workflow by hand) and the assistant turns on.\n' "$GATEWAY_SECRET"
