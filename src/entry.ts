// Con `?partida` se juega con textos y botones, sin cargar la vista 3D; sin él, la isla de siempre.
if (new URLSearchParams(location.search).has('partida')) void import('./play/page');
else void import('./main');
