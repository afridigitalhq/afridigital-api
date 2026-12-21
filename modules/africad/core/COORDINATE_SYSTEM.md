# AfriCAD Coordinate System

## Local building coordinates

AfriCAD uses a local Cartesian coordinate system measured in millimetres.

- Origin `(0, 0)` is the north-west corner of the local building footprint.
- Positive X runs east, across the building width.
- Positive Y runs south, across the building depth.

The four building boundaries are:

| Side | Local coordinate | Extent |
|---|---|---|
| North | `y = 0` | `x: 0` to `building.width` |
| South | `y = building.depth` | `x: 0` to `building.width` |
| East | `x = building.width` | `y: 0` to `building.depth` |
| West | `x = 0` | `y: 0` to `building.depth` |

## Site transformation

Local coordinates are transformed to site coordinates using building origin
`(Ox, Oy)` and orientation `theta`:

`X = Ox + x*cos(theta) - y*sin(theta)`

`Y = Oy + x*sin(theta) + y*cos(theta)`

Orientation is expressed in degrees. Local side names describe the building's
unrotated coordinate frame; they do not independently assert geographic
north after the building is rotated.

## Shared geometry contract

Room geometry, shared-boundary endpoints, entrance offsets, walls, openings,
and 2D/3D geometry must use this same local coordinate convention. Apply the
site transformation only when converting local geometry to site coordinates.
