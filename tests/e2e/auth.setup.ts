import { test as setup } from "@playwright/test";
import { credentials, hasRole, ROLES, signIn, stateFile } from "./roles";

for (const role of ROLES) {
  setup(`sign in ${role} once`, async ({ page }) => {
    setup.skip(!hasRole(role), `E2E_${role}_* not set`);
    const { email, password } = credentials(role);
    await signIn(page, email!, password!);
    await page.context().storageState({ path: stateFile(role) });
  });
}
