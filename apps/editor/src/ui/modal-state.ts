/** Whether a modal dialog is open: the page behind it must stay quiet. */
export const modalIsOpen = () =>
  document.querySelector("dialog[open]:modal") !== null;
