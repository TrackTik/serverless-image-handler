// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { S3Client } from "@aws-sdk/client-s3";
import { SecretsManagerClient } from "@aws-sdk/client-secrets-manager";

import { ImageRequest } from "../../image-request";
import { RequestTypes, StatusCodes } from "../../lib";
import { SecretProvider } from "../../secret-provider";

describe("parseImageKey", () => {
  const s3Client = new S3Client();
  const secretsManager = new SecretsManagerClient();
  const secretProvider = new SecretProvider(secretsManager);
  const OLD_ENV = process.env;

  beforeEach(() => {
    process.env = { ...OLD_ENV };
  });

  afterAll(() => {
    process.env = OLD_ENV;
  });

  it("Should pass if an image key value is provided in the default request format", () => {
    // Arrange
    const event = {
      path: "/eyJidWNrZXQiOiJteS1zYW1wbGUtYnVja2V0Iiwia2V5Ijoic2FtcGxlLWltYWdlLTAwMS5qcGcifQ==",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.DEFAULT);

    // Assert
    const expectedResult = "sample-image-001.jpg";
    expect(result).toEqual(expectedResult);
  });

  it("should read image requests with base64 encoding having slash", () => {
    const event = {
      path: "/eyJidWNrZXQiOiJlbGFzdGljYmVhbnN0YWxrLXVzLWVhc3QtMi0wNjY3ODQ4ODU1MTgiLCJrZXkiOiJlbnYtcHJvZC9nY2MvbGFuZGluZ3BhZ2UvMV81N19TbGltTl9MaWZ0LUNvcnNldC1Gb3ItTWVuLVNOQVAvYXR0YWNobWVudHMvZmZjMWYxNjAtYmQzOC00MWU4LThiYWQtZTNhMTljYzYxZGQzX1/Ys9mE2YrZhSDZhNmK2YHYqiAoMikuanBnIiwiZWRpdHMiOnsicmVzaXplIjp7IndpZHRoIjo0ODAsImZpdCI6ImNvdmVyIn19fQ==",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.DEFAULT);

    // Assert
    const expectedResult =
      "env-prod/gcc/landingpage/1_57_SlimN_Lift-Corset-For-Men-SNAP/attachments/ffc1f160-bd38-41e8-8bad-e3a19cc61dd3__سليم ليفت (2).jpg";
    expect(result).toEqual(expectedResult);
  });

  it("Should pass if an image key value is provided in the thumbor request format", () => {
    // Arrange
    const event = {
      path: "/filters:rotate(90)/filters:grayscale()/thumbor-image.jpg",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.THUMBOR);

    // Assert
    const expectedResult = "thumbor-image.jpg";
    expect(result).toEqual(expectedResult);
  });

  it("Should pass if an image key value is provided in the thumbor request format having open, close parentheses", () => {
    // Arrange
    const event = {
      path: "/filters:rotate(90)/filters:grayscale()/thumbor-image (1).jpg",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.THUMBOR);

    // Assert
    const expectedResult = "thumbor-image (1).jpg";
    expect(result).toEqual(expectedResult);
  });

  it("Should not include s3:bucket tag if a thumbor request includes an s3:bucket tag that is equal to the overridden bucket", () => {
    // Arrange
    const event = {
      path: "/filters:rotate(90)/s3:some-test-bucket/filters:grayscale()/thumbor-image (1).jpg",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.THUMBOR, "some-test-bucket");

    // Assert
    const expectedResult = "thumbor-image (1).jpg";
    expect(result).toEqual(expectedResult);
  });

  it("Should include s3:bucket tag if a thumbor request includes an s3:bucket tag that is not equal to the overridden bucket", () => {
    // Arrange
    const event = {
      path: "/filters:rotate(90)/filters:grayscale()/s3:some-test-bucket/thumbor-image (1).jpg",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.THUMBOR, "some-other-bucket");

    // Assert
    const expectedResult = "s3:some-test-bucket/thumbor-image (1).jpg";
    expect(result).toEqual(expectedResult);
  });

  it("Should pass if an image key value is provided in the thumbor request format having open parentheses", () => {
    // Arrange
    const event = {
      path: "/filters:rotate(90)/filters:grayscale()/thumbor-image (1.jpg",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.THUMBOR);

    // Assert
    const expectedResult = "thumbor-image (1.jpg";
    expect(result).toEqual(expectedResult);
  });

  it("Should pass if an image key value is provided in the thumbor request format having close parentheses", () => {
    // Arrange
    const event = {
      path: "/filters:rotate(90)/filters:grayscale()/thumbor-image 1).jpg",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.THUMBOR);

    // Assert
    const expectedResult = "thumbor-image 1).jpg";
    expect(result).toEqual(expectedResult);
  });

  it("Should pass if an image key value is provided in the thumbor request format having close parentheses in the middle of the name", () => {
    // Arrange
    const event = {
      path: "/filters:rotate(90)/filters:grayscale()/thumbor-image (1) suffix.jpg",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.THUMBOR);

    // Assert
    const expectedResult = "thumbor-image (1) suffix.jpg";
    expect(result).toEqual(expectedResult);
  });

  it("Should pass if an image key value is provided in the thumbor request and the path has crop filter", () => {
    // Arrange
    const event = {
      path: "/10x10:100x100/filters:rotate(90)/filters:grayscale()/thumbor-image (1) suffix.jpg",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.THUMBOR);

    // Assert
    const expectedResult = "thumbor-image (1) suffix.jpg";
    expect(result).toEqual(expectedResult);
  });

  it("Should pass if an image key value is provided in the thumbor request and the path has resize filter", () => {
    // Arrange
    const event = {
      path: "/10x10/filters:rotate(90)/filters:grayscale()/thumbor-image (1) suffix.jpg",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.THUMBOR);

    // Assert
    const expectedResult = "thumbor-image (1) suffix.jpg";
    expect(result).toEqual(expectedResult);
  });

  it("Should pass if an image key value is provided in the thumbor request and the path has crop and resize filters", () => {
    // Arrange
    const event = {
      path: "/10x20:100x200/10x10/filters:rotate(90)/filters:grayscale()/thumbor-image (1) suffix.jpg",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.THUMBOR);

    // Assert
    const expectedResult = "thumbor-image (1) suffix.jpg";
    expect(result).toEqual(expectedResult);
  });

  it('Should pass if an image key value is provided in the thumbor request and the key string has substring "fit-in"', () => {
    // Arrange
    const event = {
      path: "/fit-in/400x0/filters:fill(ffffff)/fit-in-thumbor-image (1) suffix.jpg",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.THUMBOR);

    // Assert
    const expectedResult = "fit-in-thumbor-image (1) suffix.jpg";
    expect(result).toEqual(expectedResult);
  });

  it("Should pass if the image in the sub-directory", () => {
    // Arrange
    const event = { path: "/100x100/test-100x100/test/beach-100x100.jpg" };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.THUMBOR);

    // Assert
    const expectedResult = "test-100x100/test/beach-100x100.jpg";
    expect(result).toEqual(expectedResult);
  });

  it("Should pass if an image key value is provided in the custom request format", () => {
    // Arrange
    const event = {
      path: "/filters-rotate(90)/filters-grayscale()/custom-image.jpg",
    };

    process.env = {
      REWRITE_MATCH_PATTERN: "/(filters-)/gm",
      REWRITE_SUBSTITUTION: "filters:",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.CUSTOM);

    // Assert
    const expectedResult = "custom-image.jpg";
    expect(result).toEqual(expectedResult);
  });

  it("Should pass if an image key value is provided in the custom request format", () => {
    // Arrange
    const event = {
      path: "/filters-rotate(90)/filters-grayscale()/custom-image.jpg",
    };

    process.env = {
      REWRITE_MATCH_PATTERN: "/(filters-)/gm",
      REWRITE_SUBSTITUTION: "filters:",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.CUSTOM);

    // Assert
    const expectedResult = "custom-image.jpg";
    expect(result).toEqual(expectedResult);
  });

  it("Should throw an error if an unrecognized requestType is passed into the function as a parameter", () => {
    // Arrange
    const event = {
      path: "/filters:rotate(90)/filters:grayscale()/other-image.jpg",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);

    // Assert
    try {
      imageRequest.parseImageKey(event, undefined);
    } catch (error) {
      expect(error).toMatchObject({
        status: StatusCodes.NOT_FOUND,
        code: "ImageEdits::CannotFindImage",
        message:
          "The image you specified could not be found. Please check your request syntax as well as the bucket you specified to ensure it exists.",
      });
    }
  });

  it("Should pass if an image key value is provided in the thumbor request format with a watermark containing a slash", () => {
    // Arrange
    const event = {
      path: "/fit-in/400x400/filters:watermark(bucket,folder/key.png,0,0)/image.jpg",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.THUMBOR);

    // Assert
    const expectedResult = "image.jpg";
    expect(result).toEqual(expectedResult);
  });

  it("Should pass if an image key value is provided in the thumbor request format with a watermark not containing a slash", () => {
    // Arrange
    const event = {
      path: "/fit-in/400x400/filters:watermark(bucket,key.png,0,0)/image.jpg",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);
    const result = imageRequest.parseImageKey(event, RequestTypes.THUMBOR);

    // Assert
    const expectedResult = "image.jpg";
    expect(result).toEqual(expectedResult);
  });

  it("Should return 400 if the key is not specified in the request", function () {
    // Arrange
    const event = {
      path: "/eyJidWNrZXQiOiJhbGxvd2VkQnVja2V0MDAxIiwiZWRpdHMiOnsiZ3JheXNjYWxlIjoidHJ1ZSJ9fQ==",
    };

    // Act
    const imageRequest = new ImageRequest(s3Client, secretProvider);

    // Assert
    try {
      imageRequest.parseImageKey(event, RequestTypes.DEFAULT);
    } catch (error) {
      expect(error).toMatchObject({
        status: StatusCodes.BAD_REQUEST,
        code: "ImageEdits::CannotFindImage",
        message:
          "The image you specified could not be found. Please check your request syntax as well as the bucket you specified to ensure it exists.",
      });
    }
  });

  describe("key validation", () => {
    const encode = (request: object) => `/${Buffer.from(JSON.stringify(request)).toString("base64")}`;

    it.each([
      { name: "an empty request", request: {} },
      { name: "an empty key", request: { key: "" } },
      { name: "a whitespace key", request: { key: "   " } },
      { name: "a number key", request: { key: 123 } },
      { name: "a CSV key", request: { key: "a/report.csv" } },
      { name: "a PDF key with no edits", request: { key: "a/doc.pdf" } },
      { name: "a key with a .. segment", request: { key: "a/../b.png" } },
      { name: "a key with a leading slash", request: { key: "/a/b.png" } },
      { name: "a key with no extension", request: { key: "a/b" } },
      { name: "a key with a second extension that is not an image", request: { key: "x.png.csv" } },
      { name: "a key with a trailing slash", request: { key: "a.png/" } },
      { name: "a key with a trailing dot", request: { key: "x.csv." } },
      { name: "a key with a trailing space", request: { key: "x.csv " } },
      { name: "a key with a NUL character", request: { key: "a.csv\u0000.png" } },
      { name: "a key with a newline", request: { key: "a\nb.png" } },
      { name: "a key with a DEL character", request: { key: "a\u007fb.png" } },
    ])("Should throw a 400 error for $name in the default request format", ({ request }) => {
      const imageRequest = new ImageRequest(s3Client, secretProvider);
      expect(() => imageRequest.parseImageKey({ path: encode(request) }, RequestTypes.DEFAULT)).toThrow(
        expect.objectContaining({ status: StatusCodes.BAD_REQUEST })
      );
    });

    it("Should throw an InvalidKey error that does not echo the key", () => {
      const imageRequest = new ImageRequest(s3Client, secretProvider);
      expect(() => imageRequest.parseImageKey({ path: encode({ key: "a/report.csv" }) }, RequestTypes.DEFAULT)).toThrow(
        expect.objectContaining({
          status: StatusCodes.BAD_REQUEST,
          code: "ImageKey::InvalidKey",
          message: expect.not.stringContaining("report"),
        })
      );
    });

    it.each(["a/b.png", "A.PNG", "IMG.JPG", "x..y.png", "a/b.jfif", "a/b.avif"])(
      "Should accept the key %j in the default request format",
      (key) => {
        const imageRequest = new ImageRequest(s3Client, secretProvider);
        expect(imageRequest.parseImageKey({ path: encode({ key }) }, RequestTypes.DEFAULT)).toEqual(key);
      }
    );

    it.each(["/a/%2e%2e/b.png", "/a/%2E%2E/b.png", "/a/../b.png", "/%2Fa/b.png", "/a/b%00.png"])(
      "Should throw a 400 error for the thumbor path %s",
      (path) => {
        const imageRequest = new ImageRequest(s3Client, secretProvider);
        expect(() => imageRequest.parseImageKey({ path }, RequestTypes.THUMBOR)).toThrow(
          expect.objectContaining({ status: StatusCodes.BAD_REQUEST, code: "ImageKey::InvalidKey" })
        );
      }
    );
  });
});
