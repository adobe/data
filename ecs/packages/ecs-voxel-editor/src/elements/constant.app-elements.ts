// © 2026 Adobe. MIT License. See /LICENSE for details.
import { FormDialog } from "./element.form-dialog.js";
import { MenuButton } from "./element.menu-button.js";

/** The app's shared elements by their tag names, as a view defines them. */
export const appElements: { readonly "menu-button": typeof MenuButton; readonly "form-dialog": typeof FormDialog } = { "menu-button": MenuButton, "form-dialog": FormDialog };
