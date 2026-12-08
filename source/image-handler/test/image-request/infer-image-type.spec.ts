// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { S3Client } from "@aws-sdk/client-s3";
import { SecretsManagerClient } from "@aws-sdk/client-secrets-manager";

import { ImageRequest } from "../../image-request";
import { SecretProvider } from "../../secret-provider";

describe("inferImageType", () => {
  const s3Client = new S3Client();
  const secretsManager = new SecretsManagerClient();
  const secretProvider = new SecretProvider(secretsManager);

  test.each([
    { value: "FFD8FFDB", type: "image/jpeg" },
    { value: "FFD8FFE0", type: "image/jpeg" },
    { value: "FFD8FFED", type: "image/jpeg" },
    { value: "FFD8FFEE", type: "image/jpeg" },
    { value: "FFD8FFE1", type: "image/jpeg" },
    { value: "FFD8FFE2", type: "image/jpeg" },
    { value: "89504E47", type: "image/png" },
    { value: "524946460000000057454250", type: "image/webp" },
    { value: "49492A00", type: "image/tiff" },
    { value: "4D4D002A", type: "image/tiff" },
    { value: "47494638", type: "image/gif" },
    { value: "000000006674797061766966", type: "image/avif" },
    { value: "000000006674797061766973", type: "image/avif" },
  ])('Should pass if it returns "$type" for a magic number of $value', ({ value, type }) => {
    const byteValues = value.match(/.{1,2}/g).map((x) => parseInt(x, 16));
    const imageBuffer = Buffer.from(byteValues.concat(new Array(8).fill(0x00)));

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.inferImageType(imageBuffer);

    // Assert
    expect(result).toEqual(type);
  });

  test.each([
    { name: "an unknown number", value: "00000000000000" },
    { name: "FFD8 without the third JPEG byte", value: "FFD800000000" },
    { name: "a RIFF WAVE file", value: "524946460000000057415645" },
    { name: "a RIFF AVI file", value: "524946460000000041564920" },
    { name: "a PDF file", value: "255044462D312E34" },
  ])("Should return null for $name", ({ value }) => {
    // Arrange
    const imageBuffer = Buffer.from(value, "hex");

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.inferImageType(imageBuffer);

    // Assert
    expect(result).toBeNull();
  });
});
