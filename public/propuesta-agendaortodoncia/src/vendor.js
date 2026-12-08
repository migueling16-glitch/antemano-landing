// Único punto de entrada de dependencias externas (Preact + htm, versiones exactas desde jsDelivr).
// Ningún otro archivo importa URLs: si cambia la fuente, se cambia solo aquí.
import { h, render, Fragment, Component, createContext, cloneElement, toChildArray } from 'https://cdn.jsdelivr.net/npm/preact@10.25.4/+esm';
import {
  useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef, useReducer, useContext, useId,
} from 'https://cdn.jsdelivr.net/npm/preact@10.25.4/hooks/+esm';
import htm from 'https://cdn.jsdelivr.net/npm/htm@3.1.1/+esm';

/** Plantillas JSX sin build: html`<div class="card">${x}</div>` */
export const html = htm.bind(h);

export {
  h, render, Fragment, Component, createContext, cloneElement, toChildArray,
  useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef, useReducer, useContext, useId,
};
