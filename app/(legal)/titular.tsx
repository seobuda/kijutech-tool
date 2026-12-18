export function Contacto() {
  return <a href="mailto:hola@kijutech.com">hola@kijutech.com</a>;
}

export function Titular() {
  return (
    <p>
      Enrique Eduardo Tabilo Lopez, que opera con el nombre comercial Kijutech,
      es el titular de Brain. Su domicilio es Estación 1, Caldes de Montbui, Barcelona, España.
      Puedes escribirle a <Contacto />.
    </p>
  );
}
