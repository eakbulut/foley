/* The Vue half of consumer.ts, compiled against shims.d.ts since vue is not installed here. */
import { createApp } from "vue";
import { FoleyPlugin, getSpec } from "@foleyjs/vue";

const app = createApp({});
app.use(FoleyPlugin);
app.use(FoleyPlugin, { theme: { name: "Acme", cues: { success: getSpec("success") } } });
// @ts-expect-error unknown theme name
app.use(FoleyPlugin, { theme: "vaporwave" });
// @ts-expect-error unknown setting
app.use(FoleyPlugin, { loudness: 1 });
