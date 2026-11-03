// Dyson Sphere Program's proliferators: a node sprays its inputs with Proliferator Mk.I-III for extra products
// (recipes that allow them) or a production speedup. Each item sprayed uses 1 / sprays of a proliferator, and a
// sprayed machine draws more power. Numbers from FactorioLab's data for DSP 0.10.29 (see CREDITS.md).

/** By the name the node field shows: the proliferator item, sprays per item, extra power, and the two bonuses. */
const TIERS = {
  "Mk.I": {
    item: "proliferator-1",
    sprays: 12,
    power: 0.3,
    products: 0.125,
    speedup: 0.25,
  },
  "Mk.II": {
    item: "proliferator-2",
    sprays: 24,
    power: 0.7,
    products: 0.2,
    speedup: 0.5,
  },
  "Mk.III": {
    item: "proliferator-3",
    sprays: 60,
    power: 1.5,
    products: 0.25,
    speedup: 1,
  },
};
const NONE = "None";
const PRODUCTS = "Extra products";
const SPEEDUP = "Production speedup";

/** Buildings with a proliferator slot. */
const SPRAYABLE = new Set([
  "assembling-machine-1",
  "assembling-machine-2",
  "assembling-machine-3",
  "df-recomposing-assembler",
  "arc-smelter",
  "plane-smelter",
  "df-negentropy-smelter",
  "oil-refinery",
  "chemical-plant",
  "quantum-chemical-plant",
  "ray-receiver-pro",
  "ray-receiver-dark-fog",
  "fractionator",
  "miniature-particle-collider",
  "matrix-lab",
  "df-self-evolution-lab",
]);

/** Recipes that allow extra products; the others only speed up. */
const PRODUCTIVE = new Set([
  "accumulator",
  "accumulator-full",
  "advanced-mining-machine",
  "annihilation-constraint-sphere",
  "arc-smelter",
  "artificial-star",
  "assembling-machine-1",
  "automatic-piler",
  "carbon-nanotube",
  "carbon-nanotube-advanced",
  "casimir-crystal",
  "casimir-crystal-advanced",
  "chemical-plant",
  "circuit-board",
  "conveyor-belt-1",
  "copper-ingot",
  "crystal-silicon",
  "crystal-silicon-advanced",
  "deuteron-fuel-rod",
  "df-antimatter-capsule",
  "df-attack-drone",
  "df-battlefield-analysis-base",
  "df-combustible-unit",
  "df-corvette",
  "df-crystal-explosive-unit",
  "df-crystal-shell-set",
  "df-dark-fog-lens",
  "df-destroyer",
  "df-engine",
  "df-explosive-unit",
  "df-gauss-turret",
  "df-gravity-missile-set",
  "df-high-explosive-shell-set",
  "df-implosion-cannon",
  "df-jammer-tower",
  "df-jamming-capsule",
  "df-laser-turret",
  "df-magnum-ammo-box",
  "df-missile-set",
  "df-missile-turret",
  "df-planetary-shield-generator",
  "df-plasma-capsule",
  "df-plasma-turret",
  "df-plasma-turret-sr",
  "df-precision-drone",
  "df-prototype",
  "df-shell-set",
  "df-superalloy-ammo-box",
  "df-supersonic-missile-set",
  "df-suppressing-capsule",
  "df-titanium-ammo-box",
  "diamond",
  "diamond-advanced",
  "dyson-sphere-component",
  "electric-motor",
  "electromagnetic-matrix",
  "electromagnetic-turbine",
  "em-rail-ejector",
  "energetic-graphite",
  "energy-exchanger",
  "energy-matrix",
  "foundation",
  "fractionator",
  "frame-material",
  "gear",
  "geothermal-power-station",
  "glass",
  "graphene",
  "graphene-advanced",
  "graviton-lens",
  "gravity-matrix",
  "high-purity-silicon",
  "hydrogen-fuel-rod",
  "information-matrix",
  "iron-ingot",
  "logistics-bot",
  "logistics-distributor",
  "logistics-drone",
  "logistics-vessel",
  "magnet",
  "magnetic-coil",
  "matrix-lab",
  "microcrystalline-component",
  "mini-fusion-power-plant",
  "miniature-particle-collider",
  "mining-machine",
  "oil-extractor",
  "oil-refinery",
  "organic-crystal",
  "organic-crystal-original",
  "particle-broadband",
  "particle-container",
  "particle-container-advanced",
  "photon-combiner",
  "photon-combiner-advanced",
  "plane-filter",
  "planetary-logistics-station",
  "plasma-exciter",
  "plasma-refining",
  "plastic",
  "prism",
  "processor",
  "proliferator-1",
  "proliferator-2",
  "proliferator-3",
  "quantum-chip",
  "ray-receiver",
  "reinforced-thruster",
  "silicon-ore",
  "small-carrier-rocket",
  "solar-panel",
  "solar-sail",
  "sorter-1",
  "space-warper",
  "space-warper-advanced",
  "splitter",
  "spray-coater",
  "steel",
  "stone-brick",
  "storage-1",
  "storage-2",
  "storage-tank",
  "strange-matter",
  "structure-matrix",
  "sulfuric-acid",
  "super-magnetic-ring",
  "tesla-tower",
  "thermal-power-plant",
  "thruster",
  "titanium-alloy",
  "titanium-crystal",
  "titanium-glass",
  "titanium-ingot",
  "traffic-monitor",
  "universe-matrix",
  "vertical-launching-silo",
  "water-pump",
  "wind-turbine",
]);

function tierOf(node) {
  return SPRAYABLE.has(node.building.id) ? TIERS[node.fields.proliferator] : undefined;
}

function boosts(node) {
  return node.fields.mode === PRODUCTS && PRODUCTIVE.has(node.recipe.id);
}

export default {
  id: "dyson-sphere-program",

  nodeFields(building) {
    if (!SPRAYABLE.has(building.id)) return {};
    return {
      proliferator: { kind: "choice", label: "Proliferator", options: [NONE, ...Object.keys(TIERS)], default: NONE },
      mode: { kind: "choice", label: "Spray for", options: [PRODUCTS, SPEEDUP], default: PRODUCTS },
    };
  },

  metrics: { power: { label: "Power use", unit: "MW" } },

  effectiveRecipe(node) {
    const { recipe } = node;
    const tier = tierOf(node);
    if (!tier) return { time: recipe.time, in: recipe.in, out: recipe.out };
    const sprayed = Object.values(recipe.in).reduce((sum, amount) => sum + amount, 0);
    const input = { ...recipe.in, [tier.item]: (recipe.in[tier.item] ?? 0) + sprayed / tier.sprays };
    if (boosts(node)) {
      const out = Object.fromEntries(
        Object.entries(recipe.out).map(([item, amount]) => [item, amount * (1 + tier.products)]),
      );
      return { time: recipe.time, in: input, out };
    }
    if (node.fields.mode === PRODUCTS) return { time: recipe.time, in: input, out: recipe.out };
    return { time: recipe.time / (1 + tier.speedup), in: input, out: recipe.out };
  },

  validate(node) {
    if (!tierOf(node) || node.fields.mode !== PRODUCTS || PRODUCTIVE.has(node.recipe.id)) return [];
    return [
      {
        kind: "warning",
        message: `${node.recipe.name ?? node.recipe.id} allows no extra products: spray for a production speedup`,
      },
    ];
  },

  derive(node) {
    const tier = tierOf(node);
    return { power: node.machines * (node.building.power?.consume ?? 0) * (1 + (tier?.power ?? 0)) };
  },
};
