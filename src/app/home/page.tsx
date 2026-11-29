import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Homepage } from "./homepage";

const sans = Geist({ variable: "--font-geist", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Pulse PM: ship the plan, skip the busywork",
  description:
    "The project workspace with an AI agent built in. Sprints, backlogs, capacity, budgets and reports, run by a teammate that acts as you, within your role.",
};

/** Public marketing homepage. Logged-out visitors to `/` are sent here by the middleware. */
export default function HomePage() {
  return (
    <div className={`${sans.variable} ${mono.variable}`}>
      <Homepage />
    </div>
  );
}
