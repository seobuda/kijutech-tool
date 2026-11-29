-- Google Ads · mejoras D7 y D8 de la revisión de Fable (29 nov 2026). Solo datos: versión 2 del prompt ads_juez_terminos.
-- Con la cola larga (D8) el juez ve muchos más términos cortos, y algunos de los que el léxico ya no bloquea (D7) llegan a él:
-- «presupuesto gratis», «primera consulta gratuita», «reclamar salarios» para un laboralista, «casero» como arrendador o una
-- calle con nombre de ciudad. La v2 se lo dice expresamente. Solo cambia si el prompt sigue en la v1 original (si alguien lo
-- editó desde el panel, no se pisa). El examen del prompt (lib/ads/term-evals.ts) lleva esos casos como críticos.
UPDATE "ai_prompts"
SET
  "system_prompt" = replace(
    replace(
      replace(
        "system_prompt",
        $old1$pregunte el precio, opiniones o un horario, o busque «cerca de mí».$old1$,
        $new1$pregunte el precio, opiniones o un horario, o busque «cerca de mí». Pedir presupuesto, una primera consulta, una visita, una valoración o un diagnóstico «gratis» o «gratuito» es intención de compra: relacionado.$new1$
      ),
      $old2$   - gratis: quiere algo gratis, hacerlo él mismo, un tutorial o algo de segunda mano.$old2$,
      $new2$   - gratis: quiere el servicio o el producto gratis, hacerlo él mismo, un tutorial, una plantilla o algo de segunda mano (salvo que el cliente lo venda). Nunca por pedir presupuesto, consulta, visita o valoración gratis.
   Para un abogado o una asesoría, reclamar un sueldo, un salario o una indemnización es su servicio, no empleo.$new2$
    ),
    $old3$Responde solo con el JSON pedido.$old3$,
    $new3$8. Palabras con dos sentidos: «casero» puede ser el arrendador (cliente posible de un abogado o una inmobiliaria); «calle Valencia», «avenida de Madrid» o «plaza de España» son calles dentro de la zona, no otra ciudad.
Responde solo con el JSON pedido.$new3$
  ),
  "version" = "version" + 1,
  "updated_at" = now()
WHERE "key" = 'ads_juez_terminos'
  AND "version" = 1
  AND position($chk$pregunte el precio, opiniones o un horario, o busque «cerca de mí».$chk$ IN "system_prompt") > 0
  AND position($chk2$   - gratis: quiere algo gratis, hacerlo él mismo, un tutorial o algo de segunda mano.$chk2$ IN "system_prompt") > 0;
