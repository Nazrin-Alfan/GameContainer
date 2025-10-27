const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  selectAndScanFolder: () => ipcRenderer.invoke('select-and-scan-folder'),
  selectSingleFile: () => ipcRenderer.invoke('select-single-file'),
  loadGameList: () => ipcRenderer.invoke('load-game-list'),
  addGameEntry: (entry) => ipcRenderer.invoke('add-game-entry', entry),
  overwriteGameList: (updatedList) => ipcRenderer.invoke('overwrite-game-list', updatedList),
  selectImageFile: () => ipcRenderer.invoke('select-image-file'),
  searchGoogleImages: (params) => ipcRenderer.invoke('search-google-images', params)
  openEditWindow: (game, index) => ipcRenderer.invoke('open-edit-window', game, index)



});
