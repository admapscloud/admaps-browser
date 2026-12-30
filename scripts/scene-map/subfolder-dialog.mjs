// ADMaps Browser, the scene map — asks which subfolder the cards go to: a new one or one of those the folder has.

const _t = (key) => game.i18n.localize(`ADMAPS_BROWSER.sceneMap.${key}`);

/**
 * @param {string|null} parent              the folder whose subfolders are offered
 * @param {{x: number, y: number}} [at]     where on the screen to ask
 * @returns {Promise<{id?: string, name?: string}|null>}
 */
export function askSubfolder(parent, at) {
  const folders = game.folders.filter((f) => f.type === "Scene" && (f.folder?.id ?? null) === parent)
    .sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
  const { createFormGroup, createSelectInput, createTextInput } = foundry.applications.fields;
  const select = createSelectInput({
    name: "folder", value: "", options: [{ value: "", label: _t("newSubfolder") }, ...folders.map((f) => ({ value: f.id, label: f.name }))],
  });
  const name = createTextInput({ name: "name", value: "", placeholder: Folder.implementation.defaultName(), autofocus: true });
  const content = document.createElement("div");
  if (folders.length) content.append(createFormGroup({ label: _t("subfolder"), input: select }));
  const nameGroup = createFormGroup({ label: _t("subfolderName"), input: name });
  content.append(nameGroup);

  return foundry.applications.api.DialogV2.prompt({
    window: { title: "ADMAPS_BROWSER.sceneMap.toSubfolder", icon: "fa-solid fa-folder-tree" },
    position: { width: 400, ...(at ? { left: at.x, top: at.y } : {}) },
    content: content.innerHTML,          // 12 takes only text
    rejectClose: false,
    render: (_event, dialog) => {
      const el = dialog.element ?? dialog;                               // 12 hands the element itself
      const folder = el.querySelector("[name=folder]");
      folder?.addEventListener("change", () => { el.querySelector("[name=name]").closest(".form-group").hidden = !!folder.value; });
    },
    ok: {
      label: "ADMAPS_BROWSER.sceneMap.add", icon: "fa-solid fa-check",
      callback: (_event, button) => {
        const { folder, name } = button.form.elements;
        return folder?.value ? { id: folder.value } : { name: name.value.trim() };
      },
    },
  });
}
