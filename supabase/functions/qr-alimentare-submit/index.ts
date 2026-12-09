// QR Alimentare Submit - publică (verify_jwt=false). Doar entrypoint-ul: logica stă în handler.ts (testată în handler_test.ts).
import { depsReale, handler } from "./handler.ts";

Deno.serve((req: Request) => handler(req, depsReale));
