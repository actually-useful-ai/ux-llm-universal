// Only the public IO build has a single server-selected model and limited tools.
export const hosted = import.meta.env.VITE_IO_HOSTED === "true";
