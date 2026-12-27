// Vista preparada en este teléfono. No se sube a ningún servidor.
// La usan la página de subida y el visor, los dos en el mismo sitio.

var LOCAL_DB = "visor360-local";
var LOCAL_STORE = "vista";
var LOCAL_KEY = "actual";

function abrirLocal() {
  return new Promise(function (resolve, reject) {
    var req = indexedDB.open(LOCAL_DB, 1);
    req.onupgradeneeded = function () {
      var db = req.result;
      if (!db.objectStoreNames.contains(LOCAL_STORE)) db.createObjectStore(LOCAL_STORE);
    };
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(new Error("No se pudo abrir el almacenamiento de este teléfono.")); };
  });
}

function guardarVistaLocal(data) {
  return abrirLocal().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(LOCAL_STORE, "readwrite");
      tx.objectStore(LOCAL_STORE).put(data, LOCAL_KEY);
      tx.oncomplete = function () { db.close(); resolve(); };
      tx.onerror = function () { db.close(); reject(new Error("No se pudo guardar la vista en este teléfono.")); };
    });
  });
}

function leerVistaLocal() {
  return abrirLocal().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(LOCAL_STORE, "readonly");
      var req = tx.objectStore(LOCAL_STORE).get(LOCAL_KEY);
      req.onsuccess = function () { db.close(); resolve(req.result || null); };
      req.onerror = function () { db.close(); reject(new Error("No se pudo leer la vista guardada.")); };
    });
  });
}

function borrarVistaLocal() {
  return abrirLocal().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(LOCAL_STORE, "readwrite");
      tx.objectStore(LOCAL_STORE).delete(LOCAL_KEY);
      tx.oncomplete = function () { db.close(); resolve(); };
      tx.onerror = function () { db.close(); reject(new Error("No se pudo borrar la vista.")); };
    });
  });
}
