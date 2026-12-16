export const state = {
  info: { classes: 202, models: {}, brands: {}, rows: {}, garage: {}, paints: {}, bodies: {}, samples: 0 },
  wall: { names: [], brands: [], cols: 16, rows: 13 },
  tab: 'photo',
  photo: { phase: 'idle', car: null },
  video: { phase: 'idle', car: null },
  sample: { kind: 'sieu_xe', color: '#B8080F' },
};

export const resultCar = (label, kind, color, sure) => ({
  label,
  kind,
  color: color.hex,
  sure,
  exact: sure && label.startsWith('VinFast'),
});
