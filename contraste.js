// Contraste del color del cliente. Lo usan el visor y la galería.
// Si el acento no se lee sobre blanco, el texto activo pasa a negro.
// Si el acento no se distingue del fondo del visor, el anillo de foco pasa a negro.

function contrasteHex(a, b) {
  function canal(hex) {
    var h = String(hex || "").replace("#", "").trim();
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    if (h.length < 6) return null;
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ];
  }
  function luz(rgb) {
    var partes = rgb.map(function (c) {
      var x = c / 255;
      return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * partes[0] + 0.7152 * partes[1] + 0.0722 * partes[2];
  }
  var ra = canal(a);
  var rb = canal(b);
  if (!ra || !rb || ra.some(isNaN) || rb.some(isNaN)) return 1;
  var ha = luz(ra);
  var hb = luz(rb);
  var claro = Math.max(ha, hb);
  var oscuro = Math.min(ha, hb);
  return (claro + 0.05) / (oscuro + 0.05);
}

function coloresDeAcento(accent) {
  var contraBlanco = contrasteHex(accent, "#ffffff");
  var contraFondo = contrasteHex(accent, "#F3F4F6");
  return {
    texto: contraBlanco < 4.5 ? "#111827" : "#ffffff",
    foco: contraFondo < 3 ? "#111827" : accent,
    contraBlanco: contraBlanco,
    contraFondo: contraFondo,
  };
}
