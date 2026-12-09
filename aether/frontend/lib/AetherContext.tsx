"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { AuthUser } from "@/lib/api";
import { useAuth } from "@/lib/AuthContext";

export const SUPPORTED_CITIES = ["Kolkata", "Delhi", "Mumbai"] as const;

interface AetherContextValue {
  city: string;
  setCity: (city: string) => void;
  selectedWardId: number | null;
  setSelectedWardId: (id: number | null) => void;
  selectedWardName: string | null;
  setSelectedWardName: (name: string | null) => void;
  savedLocations: string[];
  toggleSavedLocation: (location: string) => void;
  aqiThreshold: number;
  setAqiThreshold: (threshold: number) => void;
  preferredLang: "en" | "bn" | "hi";
  setPreferredLang: (lang: "en" | "bn" | "hi") => void;
  authUser: AuthUser | null;
  isCommissioner: boolean;
  isOfficerOrAbove: boolean;
  openAuthModal: () => void;
}

const AetherContext = createContext<AetherContextValue>({
  city: "Kolkata",
  setCity: () => {},
  selectedWardId: null,
  setSelectedWardId: () => {},
  selectedWardName: null,
  setSelectedWardName: () => {},
  savedLocations: [],
  toggleSavedLocation: () => {},
  aqiThreshold: 200,
  setAqiThreshold: () => {},
  preferredLang: "en",
  setPreferredLang: () => {},
  authUser: null,
  isCommissioner: false,
  isOfficerOrAbove: false,
  openAuthModal: () => {},
});

export function AetherProvider({ children }: { children: React.ReactNode }) {
  const { user: authUser } = useAuth();
  const [city, setCityState] = useState<string>("Kolkata");
  const [selectedWardId, setSelectedWardId] = useState<number | null>(null);
  const [selectedWardName, setSelectedWardName] = useState<string | null>(null);
  const [savedLocations, setSavedLocations] = useState<string[]>([]);
  const [aqiThreshold, setAqiThresholdState] = useState<number>(200);
  const [preferredLang, setPreferredLangState] = useState<"en" | "bn" | "hi">("en");

  useEffect(() => {
    try {
      const params =
        typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
      const urlCity = params?.get("city");
      const savedCity = localStorage.getItem("aether_city");
      if (urlCity && (SUPPORTED_CITIES as readonly string[]).includes(urlCity)) {
        setCityState(urlCity);
        localStorage.setItem("aether_city", urlCity);
      } else if (savedCity && (SUPPORTED_CITIES as readonly string[]).includes(savedCity)) {
        setCityState(savedCity);
      }
      const rawPrefs = localStorage.getItem("aether_prefs_v1");
      if (rawPrefs) {
        const parsed = JSON.parse(rawPrefs) as {
          savedLocations?: string[];
          aqiThreshold?: number;
          preferredLang?: "en" | "bn" | "hi";
        };
        if (Array.isArray(parsed.savedLocations)) setSavedLocations(parsed.savedLocations);
        if (typeof parsed.aqiThreshold === "number") setAqiThresholdState(parsed.aqiThreshold);
        if (parsed.preferredLang === "en" || parsed.preferredLang === "bn" || parsed.preferredLang === "hi") {
          setPreferredLangState(parsed.preferredLang);
        }
      }
      const urlLang = params?.get("lang");
      if (urlLang === "en" || urlLang === "bn" || urlLang === "hi") {
        setPreferredLangState(urlLang);
      }
    } catch {}
  }, []);

  const persistPrefs = useCallback(
    (nextLocs: string[], nextThresh: number, nextLang: "en" | "bn" | "hi") => {
      try {
        localStorage.setItem(
          "aether_prefs_v1",
          JSON.stringify({ savedLocations: nextLocs, aqiThreshold: nextThresh, preferredLang: nextLang })
        );
      } catch {}
    },
    []
  );

  const toggleSavedLocation = useCallback(
    (location: string) => {
      setSavedLocations((prev) => {
        const next = prev.includes(location) ? prev.filter((l) => l !== location) : [...prev, location];
        persistPrefs(next, aqiThreshold, preferredLang);
        return next;
      });
    },
    [aqiThreshold, preferredLang, persistPrefs]
  );

  const setAqiThreshold = useCallback(
    (threshold: number) => {
      setAqiThresholdState(threshold);
      persistPrefs(savedLocations, threshold, preferredLang);
    },
    [savedLocations, preferredLang, persistPrefs]
  );

  const setPreferredLang = useCallback(
    (lang: "en" | "bn" | "hi") => {
      setPreferredLangState(lang);
      persistPrefs(savedLocations, aqiThreshold, lang);
    },
    [savedLocations, aqiThreshold, persistPrefs]
  );

  const setCity = useCallback((nextCity: string) => {
    setCityState(nextCity);
    setSelectedWardId(null);
    setSelectedWardName(null);
    try {
      localStorage.setItem("aether_city", nextCity);
    } catch {}
  }, []);

  const isCommissioner = authUser?.role === "commissioner" || authUser?.role === "admin";
  const isOfficerOrAbove =
    authUser?.role === "commissioner" ||
    authUser?.role === "admin" ||
    authUser?.role === "ward_official" ||
    authUser?.role === "technician" ||
    authUser?.role === "field_officer";
  const openAuthModal = useCallback(() => {
    if (typeof window !== "undefined") {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.assign(`/login?next=${next}`);
    }
  }, []);

  return (
    <AetherContext.Provider
      value={{
        city,
        setCity,
        selectedWardId,
        setSelectedWardId,
        selectedWardName,
        setSelectedWardName,
        savedLocations,
        toggleSavedLocation,
        aqiThreshold,
        setAqiThreshold,
        preferredLang,
        setPreferredLang,
        authUser,
        isCommissioner,
        isOfficerOrAbove,
        openAuthModal,
      }}
    >
      {children}
    </AetherContext.Provider>
  );
}

export function useAether() {
  return useContext(AetherContext);
}
