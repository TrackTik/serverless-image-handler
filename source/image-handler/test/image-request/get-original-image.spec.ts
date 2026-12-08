// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { mockS3Commands } from "../mock";

import { S3Client } from "@aws-sdk/client-s3";
import { SecretsManagerClient } from "@aws-sdk/client-secrets-manager";

import { ImageRequest } from "../../image-request";
import { ImageHandlerError, StatusCodes } from "../../lib";
import { SecretProvider } from "../../secret-provider";

describe("getOriginalImage", () => {
  const s3Client = new S3Client();
  const secretsManager = new SecretsManagerClient();
  const secretProvider = new SecretProvider(secretsManager);

  // JPEG magic bytes (FF D8 FF) followed by sample content
  const NOT_FOUND_MESSAGE = "The image does not exist or the request may not be base64 encoded properly.";
  const mockImage = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("SampleImageContent\n")]);

  // Mock for SdkStream body
  const mockImageBody = {
    transformToByteArray: async () => new Uint8Array(mockImage),
    transformToString: async (encoding) => mockImage.toString(encoding || "utf-8"),
  };

  beforeEach(() => {
    // reset all mockS3Commands mocks
    Object.values(mockS3Commands).forEach((mock, key) => {
      mock.mockReset();
    });
  });

  it("Should pass if the proper bucket name and key are supplied, simulating an image file that can be retrieved", async () => {
    // Mock
    mockS3Commands.getObject.mockResolvedValue({ Body: mockImageBody });

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = await imageRequest.getOriginalImage("validBucket", "validKey");

    // Assert
    expect(mockS3Commands.getObject).toHaveBeenCalledWith({
      Bucket: "validBucket",
      Key: "validKey",
    });
    expect(result.originalImage).toEqual(mockImage);
  });

  it("Should throw a 404 error if an invalid file signature is found, simulating an unsupported image type", async () => {
    // Mock
    const csv = Buffer.from("id,name\n1,secret\n");
    mockS3Commands.getObject.mockResolvedValueOnce({
      Body: { transformToByteArray: async () => new Uint8Array(csv) },
      ContentType: "binary/octet-stream",
    });

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);

    // Assert
    await expect(imageRequest.getOriginalImage("validBucket", "validKey.png")).rejects.toMatchObject({
      status: StatusCodes.NOT_FOUND,
      code: "NoSuchKey",
      message: NOT_FOUND_MESSAGE,
    });
    expect(mockS3Commands.getObject).toHaveBeenCalledWith({
      Bucket: "validBucket",
      Key: "validKey.png",
    });
  });

  it("Should throw an error if an invalid bucket or key name is provided, simulating a non-existent original image", async () => {
    // Mock
    mockS3Commands.getObject.mockRejectedValue(
      new ImageHandlerError(StatusCodes.NOT_FOUND, "NoSuchKey", "SimulatedException")
    );

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);

    // Assert
    try {
      await imageRequest.getOriginalImage("invalidBucket", "invalidKey");
    } catch (error) {
      expect(mockS3Commands.getObject).toHaveBeenCalledWith({
        Bucket: "invalidBucket",
        Key: "invalidKey",
      });
      expect(error.status).toEqual(StatusCodes.NOT_FOUND);
    }
  });

  it("Should throw an error if an unknown problem happens when getting an object", async () => {
    // Mock
    mockS3Commands.getObject.mockRejectedValue(
      new ImageHandlerError(StatusCodes.INTERNAL_SERVER_ERROR, "InternalServerError", "SimulatedException")
    );

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);

    // Assert
    try {
      await imageRequest.getOriginalImage("invalidBucket", "invalidKey");
    } catch (error) {
      expect(mockS3Commands.getObject).toHaveBeenCalledWith({
        Bucket: "invalidBucket",
        Key: "invalidKey",
      });
      expect(error.status).toEqual(StatusCodes.NOT_FOUND);
    }
  });

  ["binary/octet-stream", "application/octet-stream"].forEach((contentType) => {
    test.each([
      { hex: [0x89, 0x50, 0x4e, 0x47], expected: "image/png" },
      { hex: [0xff, 0xd8, 0xff, 0xdb], expected: "image/jpeg" },
      { hex: [0xff, 0xd8, 0xff, 0xe0], expected: "image/jpeg" },
      { hex: [0xff, 0xd8, 0xff, 0xee], expected: "image/jpeg" },
      { hex: [0xff, 0xd8, 0xff, 0xe1], expected: "image/jpeg" },
      {
        hex: [0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50],
        expected: "image/webp",
      },
      { hex: [0x49, 0x49, 0x2a, 0x00], expected: "image/tiff" },
      { hex: [0x4d, 0x4d, 0x00, 0x2a], expected: "image/tiff" },
      { hex: [0x47, 0x49, 0x46, 0x38], expected: "image/gif" },
      { hex: [0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66], expected: "image/avif" },
    ])("Should pass and infer $expected content type if there is no extension", async ({ hex, expected }) => {
      // Mock
      mockS3Commands.getObject.mockResolvedValue({
        ContentType: contentType,
        Body: { transformToByteArray: async () => new Uint8Array(hex) },
      });

      // Act
      const imageRequest = new ImageRequest(s3Client, secretProvider);
      const result = await imageRequest.getOriginalImage("validBucket", "validKey");

      // Assert
      expect(mockS3Commands.getObject).toHaveBeenCalledWith({
        Bucket: "validBucket",
        Key: "validKey",
      });
      expect(result.originalImage).toEqual(Buffer.from(hex));
      expect(result.contentType).toEqual(expected);
    });
  });

  const mockObject = (body: Buffer | string, contentType?: string) => {
    const bytes = Buffer.from(body);
    mockS3Commands.getObject.mockResolvedValue({
      ContentType: contentType,
      Body: { transformToByteArray: async () => new Uint8Array(bytes) },
    });
  };
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  const csvBytes = Buffer.from("id,name,email\n1,Jane,jane@example.com\n");
  const simpleSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>';
  const illustratorSvg =
    '<?xml version="1.0" encoding="utf-8"?>\n' +
    "<!-- Generator: Adobe Illustrator 24.0.0, SVG Export Plug-In . SVG Version: 6.00 Build 0)  -->\n" +
    '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [\n' +
    Array.from(
      { length: 30 },
      (_, i) => `  <!ENTITY ns_entity_${i} "http://ns.adobe.com/Extensibility/1.0/${i}/">`
    ).join("\n") +
    "\n]>\n" +
    '<svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';

  it("Should return image/png if S3 returns image/png", async () => {
    mockObject(pngBytes, "image/png");
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = await imageRequest.getOriginalImage("validBucket", "a/b.png");
    expect(result.contentType).toEqual("image/png");
  });

  it("Should return the canonical content type if S3 returns a content type with parameters", async () => {
    mockObject(simpleSvg, "image/svg+xml; charset=utf-8");
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = await imageRequest.getOriginalImage("validBucket", "a/b.svg");
    expect(result.contentType).toEqual("image/svg+xml");
  });

  it("Should infer image/png from the bytes if S3 returns application/octet-stream", async () => {
    mockObject(pngBytes, "application/octet-stream");
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = await imageRequest.getOriginalImage("validBucket", "a/b.png");
    expect(result.contentType).toEqual("image/png");
    expect(result.originalImage).toEqual(pngBytes);
  });

  it("Should infer image/jpeg from the bytes if S3 returns no content type", async () => {
    mockObject(jpegBytes);
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = await imageRequest.getOriginalImage("validBucket", "a/b.jpg");
    expect(result.contentType).toEqual("image/jpeg");
  });

  it.each([
    { name: "a simple SVG", body: simpleSvg },
    { name: "an Illustrator SVG with a long DOCTYPE", body: illustratorSvg },
  ])("Should accept $name with an .svg key if S3 returns application/octet-stream", async ({ body }) => {
    expect(Buffer.byteLength(illustratorSvg)).toBeGreaterThan(1024);
    mockObject(body, "application/octet-stream");
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = await imageRequest.getOriginalImage("validBucket", "a/logo.SVG");
    expect(result.contentType).toEqual("image/svg+xml");
  });

  it("Should return image/jpeg for JPEG bytes with a .jpg key if S3 returns image/png", async () => {
    mockObject(jpegBytes, "image/png");
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = await imageRequest.getOriginalImage("validBucket", "a/b.jpg");
    expect(result.contentType).toEqual("image/jpeg");
  });

  it.each([
    { name: "a self-closing <svg/>", body: "<svg/>", contentType: "image/svg+xml" },
    {
      name: "a namespaced <svg:svg>",
      body: '<svg:svg xmlns:svg="http://www.w3.org/2000/svg"/>',
      contentType: undefined,
    },
    { name: "an SVG after a comment", body: "<!-- <html> -->" + simpleSvg, contentType: "binary/octet-stream" },
  ])("Should accept $name with an .svg key", async ({ body, contentType }) => {
    mockObject(body, contentType);
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = await imageRequest.getOriginalImage("validBucket", "a/b.svg");
    expect(result.contentType).toEqual("image/svg+xml");
  });

  it.each([
    { name: "CSV bytes with a .png key and S3 type text/csv", key: "a/b.png", body: csvBytes, contentType: "text/csv" },
    {
      name: "CSV bytes with a .png key and S3 type octet-stream",
      key: "a/b.png",
      body: csvBytes,
      contentType: "application/octet-stream",
    },
    {
      name: "CSV bytes with a .png key and S3 type image/png",
      key: "a/b.png",
      body: csvBytes,
      contentType: "image/png",
    },
    {
      name: "SVG bytes with a .png key and S3 type image/svg+xml",
      key: "a/b.png",
      body: simpleSvg,
      contentType: "image/svg+xml",
    },
    {
      name: "SVG bytes with an .svg key and S3 type image/png",
      key: "a/b.svg",
      body: simpleSvg,
      contentType: "image/png",
    },
    {
      name: "SVG bytes with an .svg key and S3 type text/html",
      key: "a/b.svg",
      body: simpleSvg,
      contentType: "text/html",
    },
    {
      name: "a commented <svg> followed by HTML with an .svg key",
      key: "a/b.svg",
      body: "<!--<svg>--><html><body><script>alert(1)</script></body></html>",
      contentType: "image/svg+xml",
    },
    {
      name: "an unterminated comment that hides <svg> with an .svg key",
      key: "a/b.svg",
      body: "<!-- <svg> <html><script>alert(1)</script>",
      contentType: "image/svg+xml",
    },
    { name: "SVG bytes with a .png key", key: "a/b.png", body: simpleSvg, contentType: "application/octet-stream" },
    {
      name: "HTML with an .svg key",
      key: "a/b.svg",
      body: "<html><body><script>alert(1)</script><svg></svg></body></html>",
      contentType: "application/octet-stream",
    },
    {
      name: "a RIFF WAVE file with a .webp key",
      key: "a/b.webp",
      body: Buffer.from("RIFF\x00\x00\x00\x00WAVEfmt ", "latin1"),
      contentType: "application/octet-stream",
    },
    { name: "a PDF with a .jpg key", key: "a/b.jpg", body: "%PDF-1.4\n", contentType: undefined },
  ])("Should throw a 404 error that does not echo the key for $name", async ({ key, body, contentType }) => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    mockObject(body, contentType);
    const imageRequest = new ImageRequest(s3Client, secretProvider);

    const error = await imageRequest.getOriginalImage("validBucket", key).catch((e) => e);

    expect(error).toMatchObject({ status: StatusCodes.NOT_FOUND, code: "NoSuchKey", message: NOT_FOUND_MESSAGE });
    expect(JSON.stringify(error)).not.toContain("validBucket");
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("NotAnImage"), { key, contentType });
    warnSpy.mockRestore();
  });

  it("Should map AccessDenied from S3 to a 404 error without the bucket name", async () => {
    const accessDenied = Object.assign(new Error("Access Denied"), {
      name: "AccessDenied",
      Code: "AccessDenied",
      BucketName: "secret-bucket",
      $metadata: { httpStatusCode: 403 },
    });
    mockS3Commands.getObject.mockRejectedValue(accessDenied);
    const imageRequest = new ImageRequest(s3Client, secretProvider);

    const error = await imageRequest.getOriginalImage("secret-bucket", "a/missing.png").catch((e) => e);

    expect(error).toBeInstanceOf(ImageHandlerError);
    expect(error).toMatchObject({ status: StatusCodes.NOT_FOUND, code: "NoSuchKey", message: NOT_FOUND_MESSAGE });
    expect(JSON.stringify(error)).not.toContain("secret-bucket");
    expect(error.message).not.toContain("missing.png");
  });
});
