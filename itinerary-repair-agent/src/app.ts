import { createApp } from "./appFactory";

export { createApp };

/** Default app built from the process environment; supertest drives this export. */
export const app = createApp();
