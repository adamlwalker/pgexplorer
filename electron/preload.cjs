const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("pqexplorer", {
  desktop: true,
});
