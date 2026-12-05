"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { AuthUser, getStoredUser } from "@/lib/api";

export const SUPPORTED_CITIES = ["Kolkata", "Delhi", "Mumbai"] as const;

interface AetherContextValue {
  city: string;
  setCity: (city: string) => void;
  selectedWardId: number | null;
  setSelectedWardId: (id: number | null) => void;
  selectedWardName: string | null;
  setSelectedWardName: (name: string | null) => void;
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
  authUser: null,
  isCommissioner: false,
  isOfficerOrAbove: false,
  openAuthModal: () => {},
});

export function AetherProvider({ children }: { children: React.ReactNode }) {
  const [city, setCityState] = useState<string>("Kolkata");
  const [selectedWardId, setSelectedWardId] = useState<number | null>(null);
  const [selectedWardName, setSelectedWardName] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    try {
      const savedCity = localStorage.getItem("aether_city");
      if (savedCity && (SUPPORTED_CITIES as readonly string[]).includes(savedCity)) {
        setCityState(savedCity);
      }
    } catch {}
    setAuthUser(getStoredUser());
    const onAuth = () => setAuthUser(getStoredUser());
    window.addEventListener("aether:auth-changed", onAuth);
    return () => window.removeEventListener("aether:auth-changed", onAuth);
  }, []);

  const setCity = useCallback((nextCity: string) => {
    setCityState(nextCity);
    setSelectedWardId(null);
    setSelectedWardName(null);
    try {
      localStorage.setItem("aether_city", nextCity);
    } catch {}
  }, []);

  const isCommissioner = authUser?.role === "commissioner";
  const isOfficerOrAbove =
    authUser?.role === "commissioner" || authUser?.role === "field_officer";
  const openAuthModal = useCallback(() => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("aether:open-auth"));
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
