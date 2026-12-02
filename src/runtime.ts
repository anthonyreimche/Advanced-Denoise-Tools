// Shared access to the app's React instance + the scoped API. Extensions must
// NOT bundle their own React — we use api.react (captured at activate) and build
// elements with createElement (no JSX), so nothing external needs resolving at
// bundle time.

import type { Attributes, ComponentType, ReactElement, ReactNode } from "react";
import type { SafelightAPI } from "./safelight";

let _api: SafelightAPI | null = null;

export function initRuntime(api: SafelightAPI): void {
  _api = api;
}

export function api(): SafelightAPI {
  if (!_api) throw new Error("[advanced-denoise] api used before activate()");
  return _api;
}

type WithoutChildren<P> = "children" extends keyof P ? Omit<P, "children"> : P;

/** createElement with the children as arguments, so a component whose props
 *  require `children` (Section, Stack) needn't repeat them in `props`. */
export function h<P extends object>(
  type: string | ComponentType<P>,
  props?: (Attributes & WithoutChildren<P>) | null,
  ...children: ReactNode[]
): ReactElement {
  // createElement types `props` as the component's whole props; the children
  // left out of them arrive as arguments, which createElement puts back.
  return api().react.createElement(type as string | ComponentType<WithoutChildren<P>>, props, ...children);
}
