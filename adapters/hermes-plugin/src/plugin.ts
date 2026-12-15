import { type HermesPlugin, host } from "@hermes/plugin-sdk";

import { HERMES_PLUGIN_ID, startHermesAperture } from "./hermesAperture";

/** Hermes Desktop's plugin loader imports this module's default export and calls `register`. */
const plugin: HermesPlugin = {
  id: HERMES_PLUGIN_ID,
  name: "Aperture",
  description: "Select a passage of any reply, pick an action on the Ring, and get the result in place, under it, or in a side drawer.",
  register: (ctx) => {
    const aperture = startHermesAperture({ host, ctx, doc: document });
    ctx.onDispose(aperture.dispose);
  },
};

export default plugin;
