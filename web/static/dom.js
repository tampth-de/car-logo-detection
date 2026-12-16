const OFFLINE = 'Mất kết nối tới máy chủ. Kiểm tra cửa sổ run_web.bat còn mở không.';
const SERVER_ERROR = 'Máy chủ gặp lỗi. Thử lại sau ít giây.';

export const $ = (id) => document.getElementById(id);

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key in node && key !== 'style') node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((child) => child != null));
  return node;
}

export const percent = (p) => (p >= 0.995 ? '99%+' : p < 0.01 ? '<1%' : `${Math.round(p * 100)}%`);

export const capitalize = (text) => (text ? text[0].toUpperCase() + text.slice(1) : '');

export const fullName = (car) => [car.brand, car.model, car.year].filter(Boolean).join(' ');

export function announce(text) {
  $('live').textContent = text;
}

export function showError(id, message = '') {
  $(id).textContent = message;
  $(id).hidden = !message;
}

export async function api(url) {
  let response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error(OFFLINE);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || SERVER_ERROR);
  return data;
}

export function upload(url, file, model, onProgress) {
  const body = new FormData();
  body.append('file', file, file.name || 'anh.png');
  body.append('model', model);
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', url);
    request.responseType = 'json';
    request.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    request.onload = () => {
      if (request.status === 200 && request.response) resolve(request.response);
      else reject(new Error(request.response?.error || SERVER_ERROR));
    };
    request.onerror = () => reject(new Error(OFFLINE));
    request.send(body);
  });
}
