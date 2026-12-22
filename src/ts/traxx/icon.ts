import { cloneTemplate, firstElement } from '@ts/humans/helper';
import { config } from '@ts/traxx/config';
import type { Person } from '@ts/traxx/types';

/**
 * Creates an icon from #tpl-icon; the symbols (#icon-*) live in index.html
 */
export function createIcon(name: string): SVGElement {
    const icon = firstElement<SVGElement>(cloneTemplate('tpl-icon'));
    const known = (config.icons as readonly string[]).includes(name) || name === 'plus';
    icon.querySelector('use')?.setAttribute('href', `#icon-${known ? name : 'check'}`);

    return icon;
}

/**
 * Creates a child's tag from #tpl-tag, or a clickable chip from #tpl-chip
 * The color is passed as internal custom property `--_tag-color`
 */
export function createTag(person: Person, asButton = false): HTMLElement {
    const element = firstElement(cloneTemplate(asButton ? 'tpl-chip' : 'tpl-tag'));
    element.textContent = person.name;
    element.style.setProperty('--_tag-color', `var(--tag-${person.color})`);

    return element;
}
