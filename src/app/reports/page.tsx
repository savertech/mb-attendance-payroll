import { redirect } from "next/navigation";
import { REPORT_TABS } from "./tabs";

export default function Reports() {
  redirect(REPORT_TABS[0].href);
}
