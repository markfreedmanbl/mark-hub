/**
 * Import once from every API route so the store factory is registered and the
 * adapters are loaded. Keeps route files free of ordering concerns.
 */
import "@/src/notion";
import "@/src/sources/registry";
