/* Única barrera de guardado para cambios hechos desde la interfaz compartida. */
(function (root) {
  'use strict';
  const copy = (value) => JSON.parse(JSON.stringify(value));

  function commitShared({ store, workspace, validateChange, notify, render }) {
    const book = workspace.book;
    const snapshot = book && book.snapshot();
    if (!snapshot) {
      store.sharedBook = null;
      notify('El acceso al libro compartido ya no está disponible.');
      render();
      return;
    }
    const reset = () => { store.sharedBook = copy(snapshot.document); };
    if (JSON.stringify(store.state) !== store.lastSaved) {
      store.state = JSON.parse(store.lastSaved);
      reset();
      notify('Cambia a un libro local para modificar su configuración.');
      render();
      return;
    }
    const document = copy(store.sharedBook);
    if (JSON.stringify(document) === JSON.stringify(snapshot.document)) {
      render();
      return;
    }
    const message = validateChange(document, snapshot.document);
    if (message || !workspace.canEdit()) {
      reset();
      notify(message || 'Solo se puede editar un libro compartido con permiso y conexión.');
      render();
      return;
    }
    reset();
    const pending = workspace.save(document);
    render();
    pending.then((saved) => {
      if (workspace.book === book && store.sharedBook) {
        store.sharedBook = copy(saved.document);
        render();
      }
      notify('Cambio compartido guardado.');
    }, (e) => {
      if (workspace.book === book && store.sharedBook) render();
      notify(e.draftNotPersisted
        ? 'No se pudo guardar el borrador en el dispositivo. Descárgalo antes de salir.'
        : (e.message || 'No se pudo guardar. Conserva el borrador en Compartir libros.'));
    });
  }
  root.Bolsillo = root.Bolsillo || {};
  root.Bolsillo.commitShared = commitShared;
  if (typeof module !== 'undefined' && module.exports) module.exports = commitShared;
})(typeof window !== 'undefined' ? window : globalThis);
