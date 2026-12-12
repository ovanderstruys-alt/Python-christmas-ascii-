// Item definitions. Weight in kg. `use` describes what happens when the item is consumed/used.

export const ITEMS = {
  // Food
  canned_beans: { name: 'Canned Beans', cat: 'food', weight: 0.45, stack: 4, model: 'can', color: 0x9c3b2a, use: { hunger: 32, thirst: -4 }, desc: 'Salty, filling, still sealed.' },
  canned_peaches: { name: 'Canned Peaches', cat: 'food', weight: 0.42, stack: 4, model: 'can', color: 0xd99a3a, use: { hunger: 22, thirst: 9 }, desc: 'Sweet syrup. Restores a little thirst too.' },
  energy_bar: { name: 'Energy Bar', cat: 'food', weight: 0.08, stack: 6, model: 'bar', color: 0x3b6fa8, use: { hunger: 16, stamina: 25 }, desc: 'Light and calorie dense. Gives a burst of stamina.' },
  crackers: { name: 'Crackers', cat: 'food', weight: 0.2, stack: 4, model: 'box', color: 0xc9a75a, use: { hunger: 13, thirst: -3 }, desc: 'Stale, but edible.' },
  mre: { name: 'Military Ration', cat: 'food', weight: 0.6, stack: 2, model: 'box', color: 0x5a5a3a, use: { hunger: 50, thirst: -2 }, desc: 'A full meal in a pouch.' },
  chips: { name: 'Bag of Chips', cat: 'food', weight: 0.12, stack: 4, model: 'bag', color: 0xd8b02e, use: { hunger: 9, thirst: -5 }, desc: 'Mostly air and salt.' },
  apple: { name: 'Bruised Apple', cat: 'food', weight: 0.2, stack: 4, model: 'apple', color: 0x8d2b22, use: { hunger: 9, thirst: 5, sickChance: 0.2 }, desc: 'Picked from an overgrown tree. Might be fine.' },
  // Drinks
  water_bottle: { name: 'Bottled Water', cat: 'drink', weight: 0.55, stack: 4, model: 'bottle', color: 0x7fb6d6, use: { thirst: 36 }, leaves: 'empty_bottle', desc: 'Clean water. The most valuable thing in this city.' },
  soda: { name: 'Flat Soda', cat: 'drink', weight: 0.35, stack: 4, model: 'can', color: 0xb02a2a, use: { thirst: 18, hunger: 4, stamina: 10 }, desc: 'Warm and flat. Sugar helps.' },
  dirty_water: { name: 'Rainwater', cat: 'drink', weight: 0.55, stack: 4, model: 'bottle', color: 0x8a8a6a, use: { thirst: 30, sickChance: 0.4 }, leaves: 'empty_bottle', desc: 'Unfiltered. Purify it first or risk getting sick.' },
  empty_bottle: { name: 'Empty Bottle', cat: 'tool', weight: 0.05, stack: 4, model: 'bottle', color: 0xb8c8d0, desc: 'Stand in the rain to collect water, or fill it at a rain barrel.' },
  purification_tablets: { name: 'Purification Tablets', cat: 'medical', weight: 0.02, stack: 10, model: 'pills', color: 0xe0e0e0, desc: 'Combine with rainwater to make it safe.' },
  // Medical
  bandage: { name: 'Bandage', cat: 'medical', weight: 0.06, stack: 5, model: 'bandage', color: 0xe8e2d0, use: { health: 15, bleeding: true }, desc: 'Stops bleeding and patches small wounds.' },
  painkillers: { name: 'Painkillers', cat: 'medical', weight: 0.04, stack: 5, model: 'pills', color: 0xd8d8f0, use: { health: 10 }, desc: 'Takes the edge off.' },
  antibiotics: { name: 'Antibiotics', cat: 'medical', weight: 0.04, stack: 4, model: 'pills', color: 0xf0c060, use: { cure: true, health: 5 }, desc: 'Cures sickness from bad food or water.' },
  medkit: { name: 'First Aid Kit', cat: 'medical', weight: 0.8, stack: 2, model: 'medkit', color: 0xc8302a, use: { health: 55, bleeding: true }, desc: 'Restores a large amount of health.' },
  // Vehicle & fuel
  jerry_can: { name: 'Jerry Can', cat: 'fuel', weight: 1.2, stack: 1, model: 'jerrycan', color: 0x8a1e14, capacity: 10, desc: 'Holds up to 10 L of fuel. Pour it into the car, fill it at a pump or by siphoning.' },
  siphon_hose: { name: 'Siphon Hose', cat: 'tool', weight: 0.4, stack: 1, model: 'hose', color: 0x6a8a5a, desc: 'Lets you siphon fuel from abandoned cars into a jerry can.' },
  repair_kit: { name: 'Repair Kit', cat: 'vehicle', weight: 2.5, stack: 2, model: 'toolbox', color: 0xb23a1e, repair: { engine: 38, body: 25 }, desc: 'Use near your car to repair the engine and bodywork.' },
  tyre_kit: { name: 'Tyre Repair Kit', cat: 'vehicle', weight: 1.4, stack: 2, model: 'box', color: 0x303030, repair: { tyres: 55 }, desc: 'Plugs and a pump. Use near your car to fix the tyres.' },
  scrap_metal: { name: 'Scrap Metal', cat: 'material', weight: 0.9, stack: 6, model: 'scrap', color: 0x777777, desc: 'Crafting material for repair kits.' },
  duct_tape: { name: 'Duct Tape', cat: 'material', weight: 0.2, stack: 4, model: 'tape', color: 0x9a9a9a, desc: 'Fixes almost anything. Crafting material.' },
  // Tools
  flashlight: { name: 'Flashlight', cat: 'tool', weight: 0.35, stack: 1, model: 'flashlight', color: 0x2a2a2a, desc: 'Toggle with the light button. Uses battery charge.' },
  batteries: { name: 'Batteries', cat: 'tool', weight: 0.1, stack: 6, model: 'batteries', color: 0xd0a020, desc: 'Recharges the flashlight.' },
  crowbar: { name: 'Crowbar', cat: 'tool', weight: 1.6, stack: 1, model: 'crowbar', color: 0x9a2a1a, desc: 'Pries open locked doors and vending machines.' },
  bolt_cutters: { name: 'Bolt Cutters', cat: 'tool', weight: 2.1, stack: 1, model: 'cutters', color: 0xc83c1e, desc: 'Heavy-duty cutters. Chains won\'t stop you now.', quest: true }
};

export const CATEGORY_LABEL = { food: 'Food', drink: 'Drink', medical: 'Medical', fuel: 'Fuel', vehicle: 'Vehicle', material: 'Material', tool: 'Tool' };

export const RECIPES = [
  { id: 'craft_repair', out: 'repair_kit', count: 1, needs: { scrap_metal: 2, duct_tape: 1 }, label: 'Repair Kit' },
  { id: 'purify', out: 'water_bottle', count: 1, needs: { dirty_water: 1, purification_tablets: 1 }, label: 'Purify Rainwater' },
  { id: 'craft_bandage', out: 'bandage', count: 1, needs: { duct_tape: 1, painkillers: 1 }, label: 'Field Dressing' }
];

export function itemDef(id) {
  const d = ITEMS[id];
  if (!d) throw new Error(`Unknown item ${id}`);
  return d;
}

/** Weight of a stack, including fuel in jerry cans (0.75 kg per litre). */
export function stackWeight(stack) {
  const d = ITEMS[stack.id];
  if (!d) return 0;
  return d.weight * stack.n + (stack.fuel ? stack.fuel * 0.75 : 0);
}
