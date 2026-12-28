#version 300 es
precision highp float;
uniform sampler2D surfaceMap, cloudMap, regionMap, noiseMap;
uniform vec2 anchor, viewAngles, regionOrigin;
uniform float focal, distanceToCenter, clockTime, opening, arrival, regionAlpha, cloudAlpha;
uniform int theme;
out vec4 outputColor;
const float PI=3.14159265358979;
const float R=6371.0;
const vec3 haze=vec3(.34,.68,1.);
vec2 latlong(vec3 n){
  float c=cos(viewAngles.y),s=sin(viewAngles.y);
  return vec2(atan(n.x,c*n.z-s*n.y)+viewAngles.x,asin(clamp(c*n.y+s*n.z,-1.,1.)));
}
vec2 uv(vec2 a){return vec2(a.x/(2.*PI)+.5,.5-a.y/PI);}
vec2 mercator(vec2 a){
  return vec2(fract(.5+a.x/(2.*PI)),.5-asinh(tan(clamp(a.y,-1.484,1.484)))/(2.*PI));
}
// Integrate four advected cloud strata as the camera descends through them.
float vapour(vec2 p){
  vec4 n=texture(noiseMap,p*.013);
  return dot(n,vec4(.52,.25,.15,.08));
}
float deck(vec2 slope,float height){
  float sum=0.;
  for(int i=0;i<4;i++){
    float level=6.+float(i)*4.;
    float gap=height-level;
    vec2 coord=slope*gap+vec2(12.5*float(i),clockTime*.24);
    vec2 swirl=texture(noiseMap,coord*.0023).rg-vec2(.5);
    vec2 warped=coord+swirl*6.;
    float plume=.65*vapour(warped)+.25*vapour(warped*3.4)+.1*vapour(warped*11.5);
    float mist=smoothstep(.39,.72,plume);
    sum+=(1.-sum)*mist*smoothstep(0.,10.,gap)*.93;
  }
  return sum;
}
void main(){
  vec2 slope=(gl_FragCoord.xy-anchor)/focal;
  float D=distanceToCenter;
  float h=(D-1.)*R;
  float s2=dot(slope,slope);
  float discriminant=1.-s2*(D*D-1.);
  float aa=max(fwidth(discriminant),.00001);
  float r2=s2*D*D/(1.+s2);
  float a=1.-smoothstep(-aa,aa,-discriminant);
  // The light direction sweeps over the limb as the opening camera swings into orbit.
  float sunAngle=mix(2.06,.82,smoothstep(0.,.84,opening));
  vec3 L=vec3(-.84*sin(sunAngle),.54259*sin(sunAngle),cos(sunAngle));
  vec3 V=normalize(vec3(-slope,1.));
  if (discriminant < -aa) {
    float altitude=(sqrt(r2)-1.)*R;
    if(altitude>350.)discard;
    float sun=max(0.,dot(normalize(slope),L.xy));
    float glow=exp(-altitude/46.)*(.18+sun*.65)+.2*exp(-altitude/110.)*pow(sun,18.);
    outputColor=vec4(mix(haze,vec3(.9,.96,1.),sun),glow);
    return;
  }
  float t=(D*D-1.)/(D+sqrt(max(0.,discriminant)));
  vec3 n=normalize(vec3(t*slope,D-t));
  vec2 ll=latlong(n);
  vec2 st=uv(ll);
  vec2 dx=dFdx(st),dy=dFdy(st);
  dx.x-=round(dx.x);dy.x-=round(dy.x);
  vec3 tex=textureGrad(surfaceMap,st,dx*.86,dy*.86).rgb;
  if(regionAlpha>0. && h<2800.){
    vec2 region=(mercator(ll)*256.-regionOrigin)/3.;
    vec2 fade=smoothstep(vec2(0),vec2(.105),min(region,1.-region));
    tex=mix(tex,texture(regionMap,region).rgb,fade.x*fade.y*regionAlpha*(1.-smoothstep(800.,2800.,h)));
  }
  float water=smoothstep(.008,.065,tex.b-tex.r)*smoothstep(.001,.046,tex.b-tex.g);
  float y=dot(tex,vec3(.28,.6,.12));
  // Separate sea, vegetated ground and desert tones while retaining source relief.
  vec3 ocean=mix(vec3(.035,.18,.27),vec3(.24,.50,.58),smoothstep(.025,.29,y));
  vec3 land=tex*vec3(1.08,1.03,.96);
  if(theme==1){
    land=mix(land,vec3(.91,.865,.735)*(.58+y*.84),.54);
    land+=vec3(.035,.025,.02);
    ocean+=vec3(.035,.075,.09);
  }
  if(theme==2){
    land=mix(land,vec3(.95,.94,.89)*(.82+.36*y),.86);
    ocean=mix(ocean,vec3(.59,.71,.73),.75);
  }
  vec3 base=mix(land,ocean,water);
  float mu=clamp(dot(n,V),0.,1.);
  float incidence=dot(n,L);
  float daylight=smoothstep(-.095,.16,incidence);
  float fresnel=.024+.976*pow(1.-mu,5.);
  float glint=pow(max(0.,dot(reflect(-L,n),V)),79.)*water;
  // Sky fill on the night side, direct sunlight on the day side.
  vec3 fill=mix(vec3(.035,.055,.085),vec3(.12,.14,.165),daylight);
  vec3 lit=base*base*(fill+max(incidence,0.)*1.33);
  lit+=vec3(1.,.91,.72)*glint*fresnel*5.;
  float drift=mod(clockTime,86400.)*.000004;
  if (cloudAlpha>0. && h>22.) {
    const float cloudRadius=1.+9./R;
    float tc=(D*D-cloudRadius*cloudRadius)/(D+sqrt(max(0.,cloudRadius*cloudRadius*(1.+s2)-D*D*s2)));
    vec3 cn=normalize(vec3(tc*slope,D-tc));
    vec2 q=uv(latlong(cn))+vec2(drift,0.);
    float cloud=textureGrad(cloudMap,q,dx*.85,dy*.85).r;
    // Project the sunlight ray from the surface back to the cloud shell.
    float rise=cloudRadius*cloudRadius-1.;
    float slant=rise/(sqrt(incidence*incidence+rise)+max(incidence,0.));
    vec2 shadowST=uv(latlong(normalize(n+slant*L)))+vec2(drift,0.);
    float shadow=textureGrad(cloudMap,shadowST,dx,dy).r;
    float amount=cloudAlpha*smoothstep(430.,2100.,h);
    if(h<3500.) {
      float noise=vapour(q*vec2(39000.,19500.))-.5;
      cloud+=noise*.65*(1.-smoothstep(800.,3500.,h));
    }
    lit*=1.-.44*shadow*amount*daylight;
    lit=mix(lit,vec3(1.04,1.055,1.08)*(fill+max(0.,dot(cn,L))),smoothstep(.09,.91,cloud)*amount*.83);
  }
  // Optical path through an exponential atmosphere increases toward grazing angles.
  float depth=1./sqrt(.0027+mu*mu);
  float scatter=1.-exp(-.085*depth);
  lit=mix(lit,haze*(.10+.86*daylight),scatter*min(1.,h/80.));
  lit+=vec3(.20,.34,.51)*daylight*exp(-mu*14.);
  lit+=vec3(.85,.47,.14)*exp(-abs(incidence)*18.)*scatter;
  vec3 color=sqrt(max(lit,vec3(.0)));
  if(arrival>0. && h<1100.){
    float fog=deck(slope,h);
    float coverage=(1.-smoothstep(125.,1100.,h))*smoothstep(0.,45.,h);
    color=mix(color,vec3(.82,.88,.94)+fog*.16,clamp(coverage*(fog+.27),0.,1.));
  }
  outputColor=vec4(color,a);
}
