// ----------------- Internationalization (Side Effect) ----
import { i18n } from '../platform/platform.js';

class I18n {

    constructor() {
      document.querySelectorAll('template').forEach(item => this.set(item.content));
      this.set();
    }

    set(target = document) {
      target.querySelectorAll('[data-i18n]').forEach(node => {
        let [text, attr] = node.dataset.i18n.split('|');
        text = i18n.getMessage(text);
        attr ? node.setAttribute(attr, text) : node.append(text);
      });
    }
}
new I18n();
