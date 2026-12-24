export function requireElement<ElementType extends Element>(
  selector: string,
  elementClass: new () => ElementType,
): ElementType {
  const element = document.querySelector(selector);
  if (!(element instanceof elementClass)) throw new Error(`The page has no ${selector}`);
  return element;
}
