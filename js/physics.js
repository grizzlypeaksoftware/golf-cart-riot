import * as CANNON from 'cannon-es';

// Collision groups
export const GROUP = { GROUND: 1, STATIC: 2, PROP: 4, CART: 8, DUMMY: 16 };
// Shape-level group for props light enough to be scooped up by the cart's nose.
export const LIGHT = 32;
export const STEP = 1 / 120;

export function createPhysics() {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.broadphase = new CANNON.SAPBroadphase(world);
  world.allowSleep = true;
  world.solver.iterations = 14;
  world.defaultContactMaterial.friction = 0.45;
  world.defaultContactMaterial.restitution = 0.12;

  const materials = {
    def: new CANNON.Material('def'),
    slick: new CANNON.Material('slick'), // things on castors
    dummy: new CANNON.Material('dummy'),
    cart: new CANNON.Material('cart'),
  };
  const pair = (a, b, friction, restitution) =>
    world.addContactMaterial(new CANNON.ContactMaterial(materials[a], materials[b], { friction, restitution }));
  pair('slick', 'def', 0.05, 0.2);
  pair('slick', 'slick', 0.05, 0.2);
  pair('dummy', 'def', 0.6, 0.3);
  pair('dummy', 'slick', 0.4, 0.3);
  pair('dummy', 'cart', 0.4, 0.25);
  pair('cart', 'def', 0.25, 0.1);
  pair('cart', 'slick', 0.1, 0.2);
  pair('cart', 'cart', 0.3, 0.1);

  const ground = new CANNON.Body({
    mass: 0,
    material: materials.def,
    shape: new CANNON.Plane(),
    quaternion: new CANNON.Quaternion().setFromEuler(-Math.PI / 2, 0, 0),
    collisionFilterGroup: GROUP.GROUND,
  });
  ground.updateAABB();
  world.addBody(ground);

  // Static bodies keep the bounds they were given at creation, so always
  // refresh them once the pose is final.
  function addStatic(shapes, x, y, z, yaw = 0) {
    const body = new CANNON.Body({ mass: 0, material: materials.def, collisionFilterGroup: GROUP.STATIC });
    for (const s of shapes) body.addShape(s.shape, s.offset, s.quat);
    body.position.set(x, y, z);
    body.quaternion.setFromEuler(0, yaw, 0);
    body.updateAABB();
    world.addBody(body);
    return body;
  }

  return { world, materials, ground, addStatic };
}
