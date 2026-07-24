"use client";

import { Suspense } from "react";
import { Sidebar } from "./sidebar";

function SidebarFallback() {
  return <aside className="w-[252px] shrink-0" />;
}

export function AppSidebar() {
  return (
    <Suspense fallback={<SidebarFallback />}>
      <Sidebar />
    </Suspense>
  );
}
