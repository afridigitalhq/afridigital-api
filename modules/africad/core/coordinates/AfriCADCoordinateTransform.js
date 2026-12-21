export function transformAfriCADLocalPointToSite(value, building, cos, sin) {
  return {
    x: building.origin.x + value.x * cos - value.y * sin,
    y: building.origin.y + value.x * sin + value.y * cos
  };
}
