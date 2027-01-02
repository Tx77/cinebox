const preloadedRoutes = new Set<string>();

export function hasPreloadedRoute(key: string): boolean {
  return preloadedRoutes.has(key);
}

export function markRoutePreloaded(key: string): void {
  preloadedRoutes.add(key);
}

export function clearPreloadedRoutes(): void {
  preloadedRoutes.clear();
}
