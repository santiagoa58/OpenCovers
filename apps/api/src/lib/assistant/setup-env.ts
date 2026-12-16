import type { VenueApi } from "./venue-api";

/** What a setup tool needs of the request it runs in: the venue's API, and today in the venue's time zone. */
export interface SetupEnv {
  api: VenueApi;
  today: string;
}
