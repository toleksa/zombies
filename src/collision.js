// Circle-vs-AABB collision resolution shared by player and zombies.
export function collideCircle(pos, radius, colliders) {
  for (const c of colliders) {
    if (c.active === false) continue;
    const cx = Math.max(c.minX, Math.min(pos.x, c.maxX));
    const cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
    let dx = pos.x - cx, dz = pos.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= radius * radius) continue;
    if (d2 < 1e-9) {
      // Center is inside the box: push out along the smallest penetration axis.
      const left = pos.x - c.minX, right = c.maxX - pos.x;
      const up = pos.z - c.minZ, down = c.maxZ - pos.z;
      const m = Math.min(left, right, up, down);
      if (m === left) pos.x = c.minX - radius;
      else if (m === right) pos.x = c.maxX + radius;
      else if (m === up) pos.z = c.minZ - radius;
      else pos.z = c.maxZ + radius;
      continue;
    }
    const d = Math.sqrt(d2);
    pos.x += (dx / d) * (radius - d);
    pos.z += (dz / d) * (radius - d);
  }
}