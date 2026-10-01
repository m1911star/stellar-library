/** The importer and 3D reader must agree before a document is offered as ready. */
export function supportedPageDimensions(width: number, height: number): boolean {
  return Number.isFinite(width) && Number.isFinite(height) &&
    width >= 1 && height >= 1 && width <= 14400 && height <= 14400 &&
    width / height <= 12 && height / width <= 12;
}
