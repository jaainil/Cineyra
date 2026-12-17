export async function saveAccountExport(json: string) {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'cineyra-export.json';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Give the browser time to start reading the object URL.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
