import { BookOpen, FolderOpen, Keyboard, Menu as MenuIcon } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Menu, MenuItem, MenuLink, MenuSeparator } from "./Menu.js";

const nothing = () => {};

describe("Menu", () => {
  const html = renderToStaticMarkup(
    <Menu label="Menu" icon={MenuIcon}>
      <MenuItem label="Open CBZ" icon={FolderOpen} onSelect={nothing} />
      <MenuSeparator />
    </Menu>,
  );

  it("has a named button that starts closed", () => {
    const button = /<button[^>]*aria-haspopup="menu"[^>]*>/.exec(html)?.[0];
    expect(button).toContain('aria-label="Menu"');
    expect(button).toContain('aria-expanded="false"');
  });

  it("connects the button to a named menu", () => {
    const id = /popovertarget="([^"]+)"/i.exec(html)?.[1];
    expect(id).toBeTruthy();
    const menu = /<div[^>]*role="menu"[^>]*>/.exec(html)?.[0];
    expect(menu).toContain(`id="${id}"`);
    expect(menu).toContain('popover="auto"');
    expect(menu).toContain('aria-label="Menu"');
  });
});

describe("MenuItem", () => {
  it("is named by its label and described by its shortcut", () => {
    const html = renderToStaticMarkup(
      <MenuItem
        label="Keyboard shortcuts"
        icon={Keyboard}
        keys="?"
        opensDialog
        onSelect={nothing}
      />,
    );
    expect(html).toContain('role="menuitem"');
    expect(html).toContain('aria-label="Keyboard shortcuts"');
    expect(html).toContain('aria-haspopup="dialog"');
    const id = /aria-describedby="([^"]+)"/.exec(html)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`<kbd id="${id}">?</kbd>`);
  });

  it("has no description or popup hint by default", () => {
    const html = renderToStaticMarkup(
      <MenuItem label="Open CBZ" icon={FolderOpen} onSelect={nothing} />,
    );
    expect(html).not.toContain("aria-describedby");
    expect(html).not.toContain("aria-haspopup");
  });
});

describe("MenuLink", () => {
  it("is a menu item that opens its page in a new tab", () => {
    const html = renderToStaticMarkup(
      <MenuLink
        label="User guide"
        icon={BookOpen}
        href="https://example.com/"
      />,
    );
    const link = /<a[^>]*>/.exec(html)?.[0];
    expect(link).toContain('role="menuitem"');
    expect(link).toContain('href="https://example.com/"');
    expect(link).toContain('target="_blank"');
    expect(html).toContain("User guide</a>");
  });
});
