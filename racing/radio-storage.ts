// Keep an explicit local copy only when the listener asks. Group files in a single
// transaction so a failed save leaves the previous station intact.
export async function stationFiles(files?: File[]): Promise<File[]> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("apex-gp-radio", 1)
    request.onupgradeneeded = () => request.result.createObjectStore("stations")
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise<File[]>((resolve, reject) => {
      const transaction = db.transaction("stations", files ? "readwrite" : "readonly")
      const store = transaction.objectStore("stations")
      const key = "mirror/" + location.pathname
      const read = files ? undefined : store.get(key)
      if (files?.length) store.put(files, key)
      else if (files) store.delete(key)
      transaction.onabort = () => reject(transaction.error)
      transaction.oncomplete = () => {
        const restored = read?.result
        resolve(Array.isArray(restored) ? restored.filter((item) => item instanceof File) : [])
      }
    })
  } finally {
    db.close()
  }
}
