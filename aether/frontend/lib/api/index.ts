export * from "./types";
export { API_BASE, isUsingMockData } from "./client";
export { getStoredUser, logoutUser } from "./auth";

import { aqiApi } from "./aqi";
import { forecastApi } from "./forecast";
import { advisoryApi } from "./advisory";
import { enforcementApi } from "./enforcement";
import { agentsApi } from "./agents";
import { reportsApi } from "./reports";
import { authApi } from "./auth";

export const api = {
  ...aqiApi,
  ...forecastApi,
  ...advisoryApi,
  ...enforcementApi,
  ...agentsApi,
  ...reportsApi,
  ...authApi,
};
