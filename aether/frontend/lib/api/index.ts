export * from "./types";
export { API_BASE, BACKEND_WS_BASE, getCsrfToken, isDemoEnvironment, isUsingMockData, isSourceMock, getMockSources, type MockSource } from "./client";
export { authApi, getStoredUser, logoutUser } from "./auth";

import { aqiApi } from "./aqi";
import { forecastApi } from "./forecast";
import { advisoryApi } from "./advisory";
import { enforcementApi } from "./enforcement";
import { agentsApi } from "./agents";
import { reportsApi } from "./reports";
import { authApi } from "./auth";
import { adminApi } from "./admin";

export const api = {
  ...aqiApi,
  ...forecastApi,
  ...advisoryApi,
  ...enforcementApi,
  ...agentsApi,
  ...reportsApi,
  ...authApi,
  ...adminApi,
};
