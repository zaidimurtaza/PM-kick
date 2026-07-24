import { createBrowserClient } from "@supabase/ssr";

/**
 * Supabase browser client for Client Components.
 * @returns {ReturnType<typeof createBrowserClient>} Browser client
 */
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  );
}
