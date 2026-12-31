// Fills the suggestions block from a robots-disallowed address, as Shopify themes
// do with /recommendations/products (B33 WO-001).
fetch("/assets/private/suggestions.txt")
  .then((r) => (r.ok ? r.text() : ""))
  .then((text) => {
    const box = document.querySelector("product-recommendations");
    if (!box || text === "") return;
    const heading = document.createElement("h2");
    heading.textContent = "You may also like";
    const list = document.createElement("ul");
    for (const line of text.trim().split("\n")) {
      const item = document.createElement("li");
      item.textContent = line;
      list.append(item);
    }
    box.append(heading, list);
  })
  .catch(() => {});
