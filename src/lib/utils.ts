import { clsx, type ClassValue } from "clsx";

/**
 * Merge class names with clsx
 * @param inputs - Class name values
 * @returns Combined class string
 */
export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}
