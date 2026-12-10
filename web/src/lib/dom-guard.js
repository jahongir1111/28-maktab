/**
 * Page translators (Chrome's «Translate», Google Translate) and some extensions replace the page's text nodes with
 * elements of their own. React keeps updating the nodes it made, so when one has been taken away it asks the
 * browser to insert next to it — or remove it from — a parent it no longer has, and the whole page breaks
 * (facebook/react#11538). Seen on /login: «Kirish» pressed with the page translated → the button puts its spinner
 * before its (replaced) label → «Failed to execute 'insertBefore' on 'Node'» → «Sahifada xatolik yuz berdi».
 *
 * Instead of throwing, such a call is adjusted, only when the browser would refuse it anyway:
 *  - insert before a node the translator moved into its own wrapper → before that wrapper; taken out entirely
 *    → at the end, so new content (a spinner, an error message) still shows;
 *  - remove a node the translator wrapped → from its wrapper; one already taken out → nothing to do.
 * Calls on nodes that are where React put them run unchanged.
 */
export function guardForeignDomChanges(proto = typeof Node === 'function' ? Node.prototype : null) {
  if (!proto || proto.m28DomGuard) return;
  const insertBefore = proto.insertBefore;
  const removeChild = proto.removeChild;
  let told = false;
  const tell = () => {
    if (told) return;
    told = true;
    console.warn('[m28] The page was changed by a translator or an extension; a page update was adjusted.');
  };

  proto.insertBefore = function guardedInsertBefore(node, reference) {
    if (reference && reference.parentNode !== this) {
      tell();
      let r = reference;
      while (r && r.parentNode !== this) r = r.parentNode;
      return insertBefore.call(this, node, r ?? null);
    }
    return insertBefore.call(this, node, reference);
  };

  proto.removeChild = function guardedRemoveChild(child) {
    if (child && child.parentNode !== this) {
      tell();
      if (child.parentNode && this.contains(child)) return child.parentNode.removeChild(child);
      return child;
    }
    return removeChild.call(this, child);
  };

  Object.defineProperty(proto, 'm28DomGuard', { value: true });
}
