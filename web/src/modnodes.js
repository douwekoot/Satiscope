// Resource nodes that only mods add. The map's key and filter counts leave them out of a world that has none.
export const MOD_NODES = ['Thorium', 'Deanium', 'Water Dam Node', 'Water Turbine Node'];
export const HYDRO_NODES = ['Water Dam Node', 'Water Turbine Node'];

/** The names to list: every vanilla one, and a mod's only when this world has such a node. */
export const nodesHere = (names, present) => names.filter((n) => !MOD_NODES.includes(n) || present.has(n));
