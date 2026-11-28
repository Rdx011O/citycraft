import * as THREE from 'three';
import { CHUNK_SIZE, MAP_SIZE, TILE_SIZE } from '../core/constants';

/**
 * Creates the flat 128x128 tile ground plane as a single mesh
 * with a subtle procedural tile and chunk grid shader.
 */
export function createGroundPlane(): THREE.Mesh {
  const worldSize = MAP_SIZE * TILE_SIZE;
  const geometry = new THREE.PlaneGeometry(worldSize, worldSize, 1, 1);
  geometry.rotateX(-Math.PI / 2);

  const material = new THREE.MeshStandardMaterial({
    color: 0x7cb368,
    roughness: 0.95,
    metalness: 0.0,
    flatShading: true,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTileSize = { value: TILE_SIZE };
    shader.uniforms.uChunkSize = { value: CHUNK_SIZE };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorldPos;
        uniform float uTileSize;
        uniform float uChunkSize;

        float gridLine(vec2 coord, float spacing, float thickness) {
          vec2 scaled = coord / spacing;
          vec2 grid = abs(fract(scaled - 0.5) - 0.5) / fwidth(scaled);
          float line = min(grid.x, grid.y);
          return 1.0 - min(line / thickness, 1.0);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float tileGrid = gridLine(vWorldPos.xz, uTileSize, 1.0);
        float chunkGrid = gridLine(vWorldPos.xz, uTileSize * uChunkSize, 1.4);

        // Subtle checkerboard tint per tile for low-poly readability
        vec2 tileId = floor(vWorldPos.xz / uTileSize);
        float checker = mod(tileId.x + tileId.y, 2.0);
        diffuseColor.rgb *= mix(0.985, 1.015, checker);

        // Blend subtle tile and chunk grid lines
        vec3 tileLineColor = diffuseColor.rgb * 0.88;
        vec3 chunkLineColor = diffuseColor.rgb * 0.78;
        diffuseColor.rgb = mix(diffuseColor.rgb, tileLineColor, tileGrid * 0.35);
        diffuseColor.rgb = mix(diffuseColor.rgb, chunkLineColor, chunkGrid * 0.45);`,
      );
  };

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'GroundPlane';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}
