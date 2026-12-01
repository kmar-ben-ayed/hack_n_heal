"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { session } from "./api";

/** Sends the doctor to /login when there is no session. */
export function useDoctor() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!session.get()) router.replace("/login");
    else setReady(true);
  }, [router]);
  return ready;
}
