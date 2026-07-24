import { redirect } from "next/navigation";

/** Legacy route — team roster moved to People. */
export default function TeamPageRedirect() {
  redirect("/people");
}
