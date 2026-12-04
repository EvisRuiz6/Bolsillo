/* Biblioteca local de emojis para libros, categorías y metas. */
(function (root) {
  'use strict';

  const groups = [
    { name: 'Dinero y trabajo', items: [['💰', 'bolsa de dinero'], ['💵', 'billetes'], ['💳', 'tarjeta'], ['🪙', 'moneda'], ['🏦', 'banco'], ['💼', 'maletín'], ['📈', 'gráfica'], ['🧾', 'recibo']] },
    { name: 'Hogar y vida', items: [['🏠', 'casa'], ['🔑', 'llave'], ['🛒', 'carrito'], ['🛍️', 'compras'], ['💡', 'foco'], ['🧹', 'escoba'], ['🛏️', 'cama'], ['🌱', 'planta']] },
    { name: 'Comida y bebida', items: [['🍎', 'manzana'], ['🍜', 'comida'], ['🍕', 'pizza'], ['☕', 'café'], ['🥗', 'ensalada'], ['🍞', 'pan'], ['🍰', 'pastel'], ['🥤', 'bebida']] },
    { name: 'Viajes y transporte', items: [['🚗', 'automóvil'], ['🚌', 'autobús'], ['🚲', 'bicicleta'], ['✈️', 'avión'], ['🏖️', 'playa'], ['🧳', 'maleta'], ['⛽', 'combustible'], ['🗺️', 'mapa']] },
    { name: 'Metas y celebraciones', items: [['🎯', 'meta'], ['⭐', 'estrella'], ['🏆', 'trofeo'], ['🎁', 'regalo'], ['🎉', 'celebración'], ['💍', 'anillo'], ['🎓', 'graduación'], ['🌈', 'arcoíris']] },
    { name: 'Salud y personas', items: [['❤️', 'corazón'], ['🩺', 'salud'], ['💊', 'medicina'], ['🏃', 'correr'], ['👨‍👩‍👧‍👦', 'familia'], ['👶', 'bebé'], ['🐶', 'perro'], ['🐱', 'gato']] },
    { name: 'Estudio y ocio', items: [['📚', 'libros'], ['📒', 'cuaderno'], ['✏️', 'lápiz'], ['🎮', 'videojuego'], ['🎵', 'música'], ['📱', 'teléfono'], ['🎨', 'arte'], ['⚽', 'fútbol']] }
  ];

  root.Bolsillo = root.Bolsillo || {};
  root.Bolsillo.Emoji = { groups };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.Bolsillo.Emoji;
})(typeof window !== 'undefined' ? window : globalThis);
