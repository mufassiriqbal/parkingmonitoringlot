import { auth } from "@/auth";

export default auth;

export const config = {
  runtime: "nodejs",
  matcher: ["/((?!api/auth|api/slot-layout$|api/parking/layout$|_next|favicon).*)"],
};
