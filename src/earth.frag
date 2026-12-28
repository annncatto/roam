#version 300 es
precision highp float;
uniform sampler2D surfaceMap, cloudMap, noiseMap;
uniform vec2 anchor, viewAngles;
uniform float focal, distanceToCenter, clockTime, night, arrival, cloudAlpha;
uniform int theme;
uniform vec3 sunlight;
out vec4 outputColor;
const float PI=3.14159265358979;
const float R=6371.0;
const vec3 haze=vec3(.34,.68,1.);
// Filtered transparent texels must not carry a bright fringe into the paper.
vec4 covered(vec3 color,float coverage){
  return vec4(clamp(color,0.,1.)*coverage,coverage);
}
vec2 latlong(vec3 n){
  float c=cos(viewAngles.y),s=sin(viewAngles.y);
  return vec2(atan(n.x,c*n.z-s*n.y)+viewAngles.x,asin(clamp(c*n.y+s*n.z,-1.,1.)));
}
vec2 uv(vec2 a){return vec2(a.x/(2.*PI)+.5,.5-a.y/PI);}
// Two decks at different distances provide optical flow. Each sample combines
// four precomputed frequency bands. The camera crosses a break in the clouds.
float density(vec2 p){
  vec4 n=texture(noiseMap,p);
  return dot(n,vec4(.49,.27,.16,.08));
}
vec4 layers(vec2 slope,float phase){
  float u=clamp((phase-.24)/.71,0.,1.);
  float altitude=exp2(3.6*(1.-u));
  vec2 ground=slope*altitude;
  vec2 drift=vec2(.085,-.045)*u;
  vec2 p=ground*.31+vec2(.39,.24)+drift;
  vec2 warp=texture(noiseMap,p*.39).xy-.5;
  float low=density(p+warp*.125);
  float fine=density(p*4.77+warp*.32);
  float high=density(mat2(.8,-.6,.6,.8)*(ground-slope*1.2)*.43+vec2(.47,.12)+drift*1.35);
  float cirrus=texture(cloudMap,vec2(.45,.17)+p*.12).r;
  float body=low*.37+fine*.15+high*.26+cirrus*.22;
  float thickness=smoothstep(.33,.74,body);
  float rim=clamp(.5+(fine-low)*.95,0.,1.);
  vec3 color=mix(vec3(.37,.52,.69),vec3(.98,.98,.99),thickness*.78+rim*.22);
  float edge=length(slope*vec2(.9,1.12));
  float advance=phase+(.5-body)*.29-edge*.26;
  // Start the wipe early once one source texel spans several pixels.
  float footprint=2.*PI*focal/(float(textureSize(surfaceMap,0).x)*(distanceToCenter-1.));
  float entry=.329-.067*smoothstep(1.5,3.1,footprint);
  float veil=smoothstep(entry,.446,phase+(body-.5)*.132);
  float reveal=smoothstep(.57,.805,advance);
  return vec4(color,veil*(1.-reveal));
}
void main(){
  vec2 slope=(gl_FragCoord.xy-anchor)/focal;
  float D=distanceToCenter;
  float h=(D-1.)*R;
  vec4 sky=vec4(0.);
  if(arrival>.225){
    sky=layers(slope,arrival);
    // No surface sampling during the close cloud pass. The alpha channel
    // reveals the actual street tiles beneath the lens, starting at the target.
    if(arrival>.511){
      outputColor=covered(sky.rgb,sky.a*(1.-smoothstep(.83,.99,arrival)));
      return;
    }
  }
  float s2=dot(slope,slope);
  float discriminant=1.-s2*(D*D-1.);
  float aa=max(.5*fwidth(discriminant),.00001);
  float r2=s2*D*D/(1.+s2);
  float a=smoothstep(-aa,aa,discriminant);
  // The same ray illuminates the atmosphere, the ground and the clouds.
  vec3 L=sunlight;
  vec3 V=normalize(vec3(-slope,1.));
  float bloom=0.;
  float sun=0.;
  float aureole=0.;
  vec3 flare=vec3(0.);
  if(night>0. && L.z<-.1){
    // Correct for the off-axis view, keeping the 0.53° solar disc circular.
    vec2 delta=-L.z*slope-L.xy;
    float theta=length(delta);
    float separation=length(V+L);
    float sigma=max(fwidth(theta),.0004);
    sun=(1.-smoothstep(.00465-sigma,.00465+sigma,theta))*smoothstep(.75,.94,night);
    float clear=smoothstep(-.00465,.00465,(length(L.xy)*sqrt(D*D-1.)+L.z)/D)*smoothstep(.75,.94,night);
    aureole=exp(-separation*8.)*(.37+.63*clear);
    bloom=clear*(1.25*exp(-theta*104.)+.28*exp(-theta*22.));
    flare=vec3(1.,.78,.57)*bloom;
    flare+=vec3(1.,.80,.61)*clear*.12*exp(-abs(delta.y)*640.-theta*8.);
  }
  // Evaluate the background through the entire antialiasing band. Switching
  // directly from an opaque limb to a partly covered surface leaves a gap.
  vec4 background=vec4(0.);
  if (discriminant < aa) {
    float altitude=max(0.,sqrt(r2)-1.)*R;
    if(night<=0. && altitude>200.)discard;
    float light=max(0.,dot(normalize(slope),L.xy));
    float glow=exp(-altitude/24.)*(.045+light*.15);
    background=covered(mix(vec3(.27,.38,.50),vec3(.44,.59,.73),light),glow);
    if(night>0.){
      vec3 space=vec3(.009,.018,.042)+vec3(.0,.069,.16)*(1.-night);
      vec3 limb=vec3(.035,.29,.78)*exp(-altitude/33.)+vec3(.43,.73,.98)*exp(-altitude/9.);
      limb+=vec3(.096,.27,.54)*exp(-altitude/90.);
      limb=mix(limb,vec3(1.,.48,.095)*1.6*exp(-altitude/38.),aureole);
      space+=limb*(.55+light*.47)+flare+vec3(1.,.64,.32)*aureole*.1+sun*1.35;
      background=mix(background,covered(space,1.),night);
    }
    if(discriminant<=-aa){
      outputColor=background;
      return;
    }
  }
  float t=(D*D-1.)/(D+sqrt(max(0.,discriminant)));
  vec3 n=normalize(vec3(t*slope,D-t));
  vec2 ll=latlong(n);
  vec2 st=uv(ll);
  vec2 dx=dFdx(st),dy=dFdy(st);
  dx.x-=round(dx.x);dy.x-=round(dy.x);
  vec3 tex=textureGrad(surfaceMap,st,dx*.86,dy*.86).rgb;
  float water=smoothstep(.008,.065,tex.b-tex.r)*smoothstep(.001,.046,tex.b-tex.g);
  float y=dot(tex,vec3(.28,.6,.12));
  // Separate sea, vegetated ground and desert tones while retaining source relief.
  vec3 ocean=mix(vec3(.035,.18,.27),vec3(.24,.50,.58),smoothstep(.025,.29,y));
  vec3 land=tex*vec3(1.08,1.03,.96);
  if(theme==1){
    land=mix(land,vec3(.91,.865,.735)*(.58+y*.84),.54);
    land+=vec3(.035,.025,.02);
    ocean=mix(vec3(.217,.251,.281),vec3(.467,.508,.54),smoothstep(.025,.29,y));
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
    float amount=cloudAlpha*smoothstep(430.,1370.,h);
    if(night>0.){
      // Extra cloud scales break up the satellite texture at low altitude.
      vec2 local=q*vec2(42.,21.);
      float wisps=density(local)+.48*density(local*4.2);
      float loft=cloud+.44*(wisps-.74);
      float thin=texture(cloudMap,vec2(q.x*6.,abs(fract(q.y*3.)*2.-1.))).r;
      cloud=mix(cloud,clamp(loft*.95+thin*.27,0.,1.),night);
      float crest=smoothstep(.64,.95,wisps)*cloud;
      vec3 alpenglow=mix(vec3(.095,.16,.31),vec3(.99,.53,.26),aureole);
      lit+=alpenglow*night*amount*(crest*.26+thin*.08);
    }
    lit*=1.-.44*shadow*amount*daylight;
    lit=mix(lit,vec3(1.04,1.055,1.08)*(fill+max(0.,dot(cn,L))),smoothstep(.09,.91,cloud)*amount*.83);
  }
  // Optical path through an exponential atmosphere increases toward grazing angles.
  float depth=1./sqrt(.0027+mu*mu);
  float dayRim=(1.-night)*(1.-smoothstep(.0,.23,mu));
  float scatter=1.-exp(-mix(.085,.041,dayRim)*depth);
  vec3 air=theme==1?vec3(.48,.585,.725):haze;
  lit=mix(lit,air*(.10+.86*daylight),scatter*min(1.,h/80.));
  lit+=vec3(.20,.34,.51)*daylight*exp(-mu*14.)*(1.-.78*dayRim);
  lit+=vec3(.85,.47,.14)*exp(-abs(incidence)*18.)*scatter;
  vec3 color=sqrt(max(lit,vec3(.0)));
  if(theme==1)color=mix(color,vec3(dot(color,vec3(.3,.58,.12)))*vec3(1.016,1.,.973),.24);
  if(night>0.){
    vec3 blueHour=max(vec3(.012,.023,.042),color*vec3(.69,.84,1.05)-vec3(.056));
    blueHour+=vec3(.87,.31,.051)*aureole*exp(-mu*14.);
    blueHour+=flare+vec3(.93,.64,.28)*aureole*.18;
    color=mix(color,blueHour,night);
  }
  color=mix(color,sky.rgb,sky.a);
  outputColor=mix(background,covered(color,1.),a);
}
