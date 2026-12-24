function loadCorsImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      resolve(img);
    };
    img.onerror = () => {
      reject(new Error("Image blocked or unavailable for canvas export"));
    };
    img.src = url;
  });
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(objUrl);
  }, 4000);
}

export async function exportDailySpaceCardPng(params: {
  readonly imageUrl: string;
  readonly title: string;
  readonly date: string;
  readonly credit: string;
}): Promise<boolean> {
  try {
    const img = await loadCorsImage(params.imageUrl);
    const width = 1080;
    const height = 1350;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;

    ctx.fillStyle = "#070c18";
    ctx.fillRect(0, 0, width, height);

    const imgAreaH = 1060;
    const imgRatio = (img.naturalWidth || 1) / (img.naturalHeight || 1);
    const boxRatio = width / imgAreaH;
    let drawW = width;
    let drawH = imgAreaH;
    let ox = 0;
    let oy = 0;
    if (imgRatio > boxRatio) {
      drawW = imgAreaH * imgRatio;
      ox = (width - drawW) / 2;
    } else {
      drawH = width / imgRatio;
      oy = (imgAreaH - drawH) / 2;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, imgAreaH);
    ctx.clip();
    ctx.drawImage(img, ox, oy, drawW, drawH);
    ctx.restore();

    const grad = ctx.createLinearGradient(0, imgAreaH - 180, 0, imgAreaH + 20);
    grad.addColorStop(0, "rgba(7, 12, 24, 0)");
    grad.addColorStop(1, "#070c18");
    ctx.fillStyle = grad;
    ctx.fillRect(0, imgAreaH - 180, width, 200);

    ctx.fillStyle = "#7dd3fc";
    ctx.font = "600 24px Inter, system-ui, sans-serif";
    ctx.fillText(`TODAY IN SPACE · ${params.date.toUpperCase()}`, 64, 1126);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "600 44px Inter, system-ui, sans-serif";
    const clippedTitle = params.title.length > 44 ? `${params.title.slice(0, 43)}…` : params.title;
    ctx.fillText(clippedTitle, 64, 1192);

    ctx.fillStyle = "#b4c3d8";
    ctx.font = "400 22px Inter, system-ui, sans-serif";
    ctx.fillText(params.credit, 64, 1252);

    ctx.fillStyle = "#e2e8f0";
    ctx.font = "600 22px Inter, system-ui, sans-serif";
    ctx.fillText("SKYRA", width - 140, 1296);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/png");
    });
    if (!blob) return false;
    triggerBlobDownload(blob, `skyra-space-${params.date.replace(/[^0-9-]/g, "") || "today"}.png`);
    return true;
  } catch {
    return false;
  }
}

export async function exportSplitComparePng(params: {
  readonly urlA: string;
  readonly urlB: string;
  readonly labelA: string;
  readonly labelB: string;
  readonly title: string;
  readonly splitPct: number;
}): Promise<boolean> {
  try {
    const [imgA, imgB] = await Promise.all([loadCorsImage(params.urlA), loadCorsImage(params.urlB)]);
    const size = 1024;
    const footerH = 96;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size + footerH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;

    const splitX = Math.round((Math.max(5, Math.min(95, params.splitPct)) / 100) * size);
    ctx.fillStyle = "#060a14";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.drawImage(imgB, 0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, splitX, size);
    ctx.clip();
    ctx.drawImage(imgA, 0, 0, size, size);
    ctx.restore();

    ctx.strokeStyle = "rgba(248, 250, 252, 0.92)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(splitX, 0);
    ctx.lineTo(splitX, size);
    ctx.stroke();

    ctx.fillStyle = "rgba(7, 12, 24, 0.85)";
    ctx.fillRect(16, 16, 220, 40);
    ctx.fillRect(size - 236, 16, 220, 40);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "600 19px Inter, system-ui, sans-serif";
    ctx.fillText(params.labelA, 28, 43);
    ctx.textAlign = "right";
    ctx.fillText(params.labelB, size - 28, 43);
    ctx.textAlign = "left";

    ctx.fillStyle = "#070c18";
    ctx.fillRect(0, size, size, footerH);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "600 28px Inter, system-ui, sans-serif";
    ctx.fillText(params.title, 28, size + 40);
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "500 20px Inter, system-ui, sans-serif";
    ctx.fillText(`${params.labelA} vs ${params.labelB} · WCS-aligned`, 28, size + 72);
    ctx.fillStyle = "#7dd3fc";
    ctx.font = "600 20px Inter, system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText("SKYRA", size - 28, size + 56);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/png");
    });
    if (!blob) return false;
    const slug = params.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    triggerBlobDownload(blob, `skyra-compare-${slug || "sky"}.png`);
    return true;
  } catch {
    return false;
  }
}
