import { Component } from '@theme/component';
import { fetchConfig, debounce, onAnimationEnd, prefersReducedMotion, resetShimmer } from '@theme/utilities';
import { morphSection, sectionRenderer } from '@theme/section-renderer';
import {
  ThemeEvents,
  CartUpdateEvent,
  QuantitySelectorUpdateEvent,
  CartAddEvent,
  DiscountUpdateEvent,
} from '@theme/events';
import { cartPerformance } from '@theme/performance';

/** @typedef {import('./utilities').TextComponent} TextComponent */

/**
 * A custom element that displays a cart items component.
 *
 * @typedef {object} Refs
 * @property {HTMLElement[]} quantitySelectors - The quantity selector elements.
 * @property {HTMLTableRowElement[]} cartItemRows - The cart item rows.
 * @property {TextComponent} cartTotal - The cart total.
 *
 * @extends {Component<Refs>}
 */
class CartItemsComponent extends Component {
  #debouncedOnChange = debounce(this.#onQuantityChange, 300).bind(this);

  connectedCallback() {
    super.connectedCallback();

    document.addEventListener(ThemeEvents.cartUpdate, this.#handleCartUpdate);
    document.addEventListener(ThemeEvents.discountUpdate, this.handleDiscountUpdate);
    document.addEventListener(ThemeEvents.quantitySelectorUpdate, this.#debouncedOnChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();

    document.removeEventListener(ThemeEvents.cartUpdate, this.#handleCartUpdate);
    document.removeEventListener(ThemeEvents.quantitySelectorUpdate, this.#debouncedOnChange);
  }

  /**
   * Handles QuantitySelectorUpdateEvent change event.
   * @param {QuantitySelectorUpdateEvent} event - The event.
   */
  #onQuantityChange(event) {
    const { quantity, cartLine: line } = event.detail;

    if (!line) return;

    if (quantity === 0) {
      return this.onLineItemRemove(line, event);
    }

    const row = this.#getCartItemRow(event, line);
    const key = row?.dataset?.key;

    // Prefer key-based updates (stable across reordering/nested lines).
    if (key) {
      this.updateQuantity({
        line,
        updates: { [key]: quantity },
        action: 'change',
      });
    } else {
      this.updateQuantity({
        line,
        quantity,
        action: 'change',
      });
    }
    const lineItemRow = this.refs.cartItemRows[line - 1];

    if (!lineItemRow) return;

    const textComponent = /** @type {TextComponent | undefined} */ (lineItemRow.querySelector('text-component'));
    textComponent?.shimmer();
  }

  /**
   * Returns the cart row for a given interaction.
   * Prefers event target -> DOM lookup -> refs fallback.
   * @param {Event | undefined} event
   * @param {number} line
   * @returns {HTMLTableRowElement | null}
   */
  #getCartItemRow(event, line) {
    const fromEvent =
      event?.target instanceof Element ? event.target.closest('tr[ref="cartItemRows[]"]') : null;
    if (fromEvent instanceof HTMLTableRowElement) return fromEvent;

    const input = this.querySelector(`input[data-cart-line="${line}"]`);
    const fromDom = input ? input.closest('tr[ref="cartItemRows[]"]') : null;
    if (fromDom instanceof HTMLTableRowElement) return fromDom;

    const fromRefs = this.refs.cartItemRows?.[line - 1];
    return fromRefs instanceof HTMLTableRowElement ? fromRefs : null;
  }

  /**
   * Collect the "group" for a line item (parent + nested children).
   * If the row is nested, we remove the whole parent group.
   * @param {HTMLTableRowElement | null} row
   * @returns {{ rootKey: string; keys: string[]; rows: HTMLTableRowElement[] } | null}
   */
  #getLineItemGroup(row) {
    if (!row) return null;

    const key = row.dataset.key || '';
    const parentKey = row.dataset.parentKey || '';
    const rootKey = parentKey || key;
    if (!rootKey) return null;

    /** @type {HTMLTableRowElement[]} */
    const allRows = Array.isArray(this.refs.cartItemRows) ? this.refs.cartItemRows : [];

    const byKey = new Map();
    const childrenByParent = new Map();

    for (const r of allRows) {
      const rk = r.dataset.key || '';
      if (rk) byKey.set(rk, r);

      const pk = r.dataset.parentKey || '';
      if (pk && rk) {
        const arr = childrenByParent.get(pk) || [];
        arr.push(rk);
        childrenByParent.set(pk, arr);
      }
    }

    const keys = [];
    const rows = [];
    const queue = [rootKey];
    const seen = new Set();

    while (queue.length) {
      const cur = queue.shift();
      if (!cur || seen.has(cur)) continue;
      seen.add(cur);
      keys.push(cur);

      const r = byKey.get(cur);
      if (r) rows.push(r);

      const children = childrenByParent.get(cur) || [];
      for (const childKey of children) {
        if (!seen.has(childKey)) queue.push(childKey);
      }
    }

    return { rootKey, keys, rows };
  }

  /**
   * Handles the line item removal.
   * @param {number} line - The line item index.
   * @param {Event} [event] - The triggering event (used to find the clicked row).
   */
  onLineItemRemove(line, event) {
    const cartItemRowToRemove = this.#getCartItemRow(event, line);
    const group = this.#getLineItemGroup(cartItemRowToRemove);

    // If we can resolve stable keys, remove the whole group via cart/update (robust for nested/cart-transform lines).
    if (group?.keys?.length) {
      const updates = Object.fromEntries(group.keys.map((k) => [k, 0]));
      this.updateQuantity({ line, updates, action: 'clear' });
      this.#animateRowRemoval(group.rows);
      return;
    }

    // Fallback: line-based removal.
    this.updateQuantity({ line, quantity: 0, action: 'clear' });

    if (!cartItemRowToRemove) return;

    const rowsToRemove = [
      cartItemRowToRemove,
      // Get all nested lines of the row to remove
      ...this.refs.cartItemRows.filter((row) => row.dataset.parentKey === cartItemRowToRemove.dataset.key),
    ];

    this.#animateRowRemoval(rowsToRemove);
  }

  /**
   * Adds the "removing" animation and removes rows when it completes.
   * @param {HTMLTableRowElement[]} rowsToRemove
   */
  #animateRowRemoval(rowsToRemove) {
    rowsToRemove.forEach((row) => {
      const remove = () => row.remove();

      if (prefersReducedMotion()) return remove();

      row.style.setProperty('--row-height', `${row.clientHeight}px`);
      row.classList.add('removing');

      // Remove the row after the animation ends
      onAnimationEnd(row, remove);
    });
  }

  /**
   * Updates the quantity.
   * @param {Object} config - The config.
   * @param {number} [config.line] - The line.
   * @param {number} [config.quantity] - The quantity.
   * @param {Record<string, number>} [config.updates] - Line-item key updates (preferred when available).
   * @param {string} config.action - The action.
   */
  updateQuantity(config) {
    const cartPerformaceUpdateMarker = cartPerformance.createStartingMarker(`${config.action}:user-action`);

    this.#disableCartItems();

    const { line, quantity, updates } = config;
    const { cartTotal } = this.refs;

    const cartItemsComponents = document.querySelectorAll('cart-items-component');
    const sectionsToUpdate = new Set([this.sectionId]);
    cartItemsComponents.forEach((item) => {
      if (item instanceof HTMLElement && item.dataset.sectionId) {
        sectionsToUpdate.add(item.dataset.sectionId);
      }
    });

    const sections_url = `${window.location.pathname}${window.location.search}`;
    const payload =
      updates && Object.keys(updates).length
        ? { updates }
        : {
            line: line,
            quantity: quantity,
          };

    const body = JSON.stringify({
      ...payload,
      sections: Array.from(sectionsToUpdate).join(','),
      sections_url,
    });

    cartTotal?.shimmer();

    const endpoint =
      updates && Object.keys(updates).length ? Theme.routes.cart_update_url : Theme.routes.cart_change_url;

    fetch(`${endpoint}`, fetchConfig('json', { body }))
      .then((response) => {
        return response.text();
      })
      .then((responseText) => {
        const parsedResponseText = JSON.parse(responseText);

        resetShimmer(this);

        if (parsedResponseText.errors) {
          if (typeof line === 'number') this.#handleCartError(line, parsedResponseText);
          return;
        }

        const newCartItemCount =
          typeof parsedResponseText?.item_count === 'number'
            ? parsedResponseText.item_count
            : (() => {
                // Fallback: grab the new cart item count from a hidden element in the rendered section HTML.
                const sectionHtml =
                  typeof parsedResponseText?.sections?.[this.sectionId] === 'string'
                    ? parsedResponseText.sections[this.sectionId]
                    : '';
                const sectionDoc = new DOMParser().parseFromString(sectionHtml, 'text/html');
                const newCartHiddenItemCount = sectionDoc.querySelector('[ref="cartItemCount"]')?.textContent;
                return newCartHiddenItemCount ? parseInt(newCartHiddenItemCount, 10) : 0;
              })();

        // Update data-cart-quantity for all matching variants
        this.#updateQuantitySelectors(parsedResponseText);

        this.dispatchEvent(
          new CartUpdateEvent({}, this.sectionId, {
            itemCount: newCartItemCount,
            source: 'cart-items-component',
            sections: parsedResponseText.sections,
          })
        );

        const nextHtml = parsedResponseText.sections?.[this.sectionId];
        if (typeof nextHtml === 'string') {
          void morphSection(this.sectionId, nextHtml).catch((err) => {
            console.error(err);
            sectionRenderer.renderSection(this.sectionId, { cache: false });
          });
        } else {
          sectionRenderer.renderSection(this.sectionId, { cache: false });
        }

        this.#updateCartQuantitySelectorButtonStates();
      })
      .catch((error) => {
        console.error(error);
      })
      .finally(() => {
        this.#enableCartItems();
        cartPerformance.measureFromMarker(cartPerformaceUpdateMarker);
      });
  }

  /**
   * Handles the discount update.
   * @param {DiscountUpdateEvent} event - The event.
   */
  handleDiscountUpdate = (event) => {
    this.#handleCartUpdate(event);
  };

  /**
   * Handles the cart error.
   * @param {number} line - The line.
   * @param {Object} parsedResponseText - The parsed response text.
   * @param {string} parsedResponseText.errors - The errors.
   */
  #handleCartError = (line, parsedResponseText) => {
    const quantitySelector = this.refs.quantitySelectors[line - 1];
    const quantityInput = quantitySelector?.querySelector('input');

    if (!quantityInput) throw new Error('Quantity input not found');

    quantityInput.value = quantityInput.defaultValue;

    const cartItemError = this.refs[`cartItemError-${line}`];
    const cartItemErrorContainer = this.refs[`cartItemErrorContainer-${line}`];

    if (!(cartItemError instanceof HTMLElement)) throw new Error('Cart item error not found');
    if (!(cartItemErrorContainer instanceof HTMLElement)) throw new Error('Cart item error container not found');

    cartItemError.textContent = parsedResponseText.errors;
    cartItemErrorContainer.classList.remove('hidden');
  };

  /**
   * Handles the cart update.
   *
   * @param {DiscountUpdateEvent | CartUpdateEvent | CartAddEvent} event
   */
  #handleCartUpdate = (event) => {
    if (event instanceof DiscountUpdateEvent) {
      sectionRenderer.renderSection(this.sectionId, { cache: false });
      return;
    }
    if (event.target === this) return;

    const cartItemsHtml = event.detail.data.sections?.[this.sectionId];
    if (typeof cartItemsHtml === 'string') {
      void morphSection(this.sectionId, cartItemsHtml).catch((err) => console.error(err));

      // Update button states for all cart quantity selectors after morph
      this.#updateCartQuantitySelectorButtonStates();
    } else {
      sectionRenderer.renderSection(this.sectionId, { cache: false });
    }
  };

  /**
   * Disables the cart items.
   */
  #disableCartItems() {
    this.classList.add('cart-items-disabled');
  }

  /**
   * Enables the cart items.
   */
  #enableCartItems() {
    this.classList.remove('cart-items-disabled');
  }

  /**
   * Updates quantity selectors for all matching variants in the cart.
   * @param {Object} updatedCart - The updated cart object.
   * @param {Array<{variant_id: number, quantity: number}>} [updatedCart.items] - The cart items.
   */
  #updateQuantitySelectors(updatedCart) {
    if (!updatedCart.items) return;

    for (const item of updatedCart.items) {
      const variantId = item.variant_id.toString();
      const selectors = document.querySelectorAll(
        `quantity-selector-component[data-variant-id="${variantId}"], cart-quantity-selector-component[data-variant-id="${variantId}"]`
      );

      for (const selector of selectors) {
        const input = selector.querySelector('input[data-cart-quantity]');
        if (!input) continue;

        input.setAttribute('data-cart-quantity', item.quantity.toString());

        // Update the quantity selector's internal state
        if ('updateCartQuantity' in selector && typeof selector.updateCartQuantity === 'function') {
          selector.updateCartQuantity();
        }
      }
    }
  }

  /**
   * Updates button states for all cart quantity selector components.
   */
  #updateCartQuantitySelectorButtonStates() {
    const cartQuantitySelectors = document.querySelectorAll('cart-quantity-selector-component');
    for (const selector of cartQuantitySelectors) {
      if ('updateButtonStates' in selector && typeof selector.updateButtonStates === 'function') {
        selector.updateButtonStates();
      }
    }
  }

  /**
   * Gets the section id.
   * @returns {string} The section id.
   */
  get sectionId() {
    const { sectionId } = this.dataset;

    if (!sectionId) throw new Error('Section id missing');

    return sectionId;
  }
}

if (!customElements.get('cart-items-component')) {
  customElements.define('cart-items-component', CartItemsComponent);
}
