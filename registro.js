// Alta en Nexe tras PlacetaID (página de /auth/callback). Externo para cumplir la CSP.
(()=>{
const form=document.querySelector('#registerForm');
const status=document.querySelector('#status');
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=form.querySelector('button[type="submit"]');
  button.disabled=true;
  status.textContent='Creando tu cuenta…';
  try{
    const response=await fetch(form.action,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({
      fullName:form.elements.fullName.value,
      acceptTerms:form.elements.acceptTerms.checked,
      acknowledgePrivacy:form.elements.acknowledgePrivacy.checked
    })});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error==='legal_acceptance_required'?'Debes aceptar los términos y confirmar que has leído la política de privacidad.':result.error==='registration_expired'?'La solicitud ha caducado. Vuelve a iniciar sesión con PlacetaID.':result.error==='invalid_name'?'Introduce tu nombre y apellidos.':result.error==='database_schema_missing'?'La base de datos de Nexe aún no está instalada. Contacta con Administración.':result.error==='database_schema_outdated'?'La base de datos debe actualizarse antes de crear cuentas. Contacta con Administración.':'No se pudo crear la cuenta. Inténtalo de nuevo.');
    window.location.assign('/');
  }catch(error){
    status.textContent=error.message||'No se pudo crear la cuenta. Inténtalo de nuevo.';
    button.disabled=false;
  }
});
})();
