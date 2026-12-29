// Cuenta triángulos en tres panorámicas bajas de una isla. Uso, en README.md.
const { chromium } = require('playwright');

const seed = process.argv[2] ?? 'tres';
const url = process.argv[3] ?? 'http://localhost:5198';

/** Se ejecuta en la página: `?fps` deja la vista en `window.terrain`. */
async function count(side) {
  const { vegetation, scene } = window.terrain;
  const camera = scene.activeCamera;
  const angle = side * 2.1 + 0.4;
  camera.target.set(Math.cos(angle) * 38, 0, Math.sin(angle) * 38);
  Object.assign(camera, { radius: 10, beta: 1.36, alpha: angle });
  // Lo que tarda en llegar el detalle cercano del terreno.
  await new Promise((done) => setTimeout(done, 4000));

  const eye = camera.globalPosition;
  const triangles = (mesh) => mesh.getTotalIndices() / 3;
  const result = { total: window.terrain.stats().triangles, arboles: 0, fuera: 0, tapados: 0, extraTroncos: 0 };
  for (const plot of vegetation.plots) {
    if (!plot.visible) continue;
    plot.trees.forEach((batch, kind) => {
      const { full, simple, remote, close } = vegetation;
      const detailed = plot.detail === 3 ? close[kind] : null;
      const mesh = detailed ?? (plot.detail > 0 ? full[kind] : (plot.detail < 0 && remote[kind]) || simple[kind]);
      const each = triangles(mesh);
      for (let i = 0; i < batch.thirst.length; i++) {
        const m = batch.matrices.subarray(i * 16, i * 16 + 16);
        const half = m[5] * 1.1;
        const at = eye.clone().set(m[12], m[13] + half, m[14]);
        result.arboles += each;
        if (detailed) result.extraTroncos += each - triangles(full[kind]);
        if (!scene.frustumPlanes.every((plane) => plane.dotCoordinate(at) > -1)) {
          result.fuera += each;
          continue;
        }
        // Un rayo hasta la copa: si antes toca el suelo, hay un monte delante.
        at.y += half;
        const ray = at.subtract(eye);
        const length = ray.length();
        ray.scaleInPlace(1 / length);
        for (let t = 1; t < length - 1.5; t += 0.5) {
          if (eye.y + ray.y * t >= window.terrain.heightOn(eye, ray, t)) continue;
          result.tapados += each;
          break;
        }
      }
    });
  }
  return result;
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 700, height: 404 } });
    await page.goto(`${url}/?fps#${encodeURIComponent(seed)}`);
    await page.waitForFunction(() => window.terrain?.critters?.swarms?.length, null, { timeout: 60000 });
    const views = [];
    for (let side = 0; side < 3; side++) views.push(await page.evaluate(count, side));
    console.table(views);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
